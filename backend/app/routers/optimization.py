"""Multi-Depot Vehicle Routing Optimization endpoints."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = Path(__file__).resolve().parents[3]
for _p in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from optimization.distance_matrix import DistanceMatrixService  # noqa: E402
from optimization.md_cvrp import solve_md_cvrp  # noqa: E402
from optimization.route_optimizer import get_available_solver_name  # noqa: E402

from ..auth import get_current_user, require_permission, require_roles
from ..config import get_settings
from ..database import get_db
from ..models import (
    Cargo,
    Delivery,
    Depot,
    Inventory,
    Notification,
    OptimizationRun,
    Order,
    Route,
    RouteStop,
    User,
    Vehicle,
    VehicleAssignment,
)
from ..schemas import OptimizationRequest
from ..services.fleet_service import UNDELIVERED_CARGO_STATUSES, gen_code, recompute_vehicle_cargo_weight
from ..ws_manager import ws_manager

router = APIRouter(prefix="/api/optimization", tags=["Optimization"])


def _serialize_route(r: Route) -> dict:
    return {
        "id": r.id,
        "route_code": r.route_code,
        "optimization_run_id": r.optimization_run_id,
        "depot_id": r.depot_id,
        "depot_name": r.depot.name if r.depot else None,
        "vehicle_id": r.vehicle_id,
        "registration_number": r.vehicle.registration_number if r.vehicle else None,
        "vehicle_type": r.vehicle.vehicle_type if r.vehicle else None,
        "status": r.status,
        "total_distance_km": round(r.total_distance_km, 2),
        "estimated_duration_min": round(r.estimated_duration_min, 1),
        "total_load_tons": round(r.total_load_tons, 2),
        "remaining_capacity_tons": round(r.remaining_capacity_tons, 2),
        "polyline": r.polyline_json or [],
        "is_active": r.is_active,
        "stops": [
            {
                "id": s.id,
                "stop_sequence": s.stop_sequence,
                "stop_type": s.stop_type,
                "depot_id": s.depot_id,
                "customer_id": s.customer_id,
                "label": s.customer.business_name if s.customer else (s.depot.name if s.depot else s.stop_type),
                "latitude": s.latitude,
                "longitude": s.longitude,
                "planned_load_tons": round(s.planned_load_tons, 2),
                "distance_from_prev_km": round(s.distance_from_prev_km, 2),
                "eta_minutes": round(s.eta_minutes, 1),
                "status": s.status,
            }
            for s in r.stops
        ],
    }


@router.get("/info")
def optimizer_info(_: User = Depends(get_current_user)):
    s = get_settings()
    return {
        "solver": get_available_solver_name(),
        "osrm_enabled": s.ENABLE_OSRM,
        "osrm_url": s.OSRM_URL,
        "objectives": [
            {"key": "min_distance", "label": "Minimize Total Distance"},
            {"key": "min_cost", "label": "Minimize Transportation Cost"},
            {"key": "min_vehicles", "label": "Minimize Number of Trucks"},
            {"key": "max_utilization", "label": "Maximize Capacity Utilization"},
            {"key": "min_delays", "label": "Minimize Priority Delays"},
        ],
    }


@router.post("/run")
async def run_optimization(
    payload: OptimizationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("run_optimization")),
):
    s = get_settings()
    depots = (
        db.query(Depot)
        .filter(Depot.approval_status == "Approved", Depot.operating_status == "Active")
        .all()
    )
    approved_depot_ids = {d.id for d in depots}
    vehicles = db.query(Vehicle).options(selectinload(Vehicle.documents)).all()
    vehicles_by_id = {v.id: v for v in vehicles}
    statuses = ["Pending", "Assigned"] if payload.include_assigned_orders else ["Pending"]
    orders = (
        db.query(Order)
        .options(joinedload(Order.customer), joinedload(Order.goods))
        .filter(Order.status.in_(statuses))
        .all()
    )

    # Reconcile actual undelivered cargo per vehicle so stale CSV current_cargo_tons
    # never causes chk_vehicle_capacity violations when committing new assignments.
    actual_cargo_rows = (
        db.query(Cargo.assigned_vehicle_id, func.coalesce(func.sum(Cargo.weight_tons), 0.0))
        .filter(
            Cargo.assigned_vehicle_id.isnot(None),
            Cargo.delivery_status.in_(UNDELIVERED_CARGO_STATUSES),
        )
        .group_by(Cargo.assigned_vehicle_id)
        .all()
    )
    actual_cargo_by_vehicle = {int(vid): round(float(total or 0.0), 3) for vid, total in actual_cargo_rows}

    inv_rows = db.query(Inventory).all()
    inv_obj_map = {(i.depot_id, i.goods_id): i for i in inv_rows}
    inv_map = {
        (i.depot_id, i.goods_id): float(i.quantity_tons - i.reserved_tons)
        for i in inv_rows
        if i.depot_id in approved_depot_ids
    }

    depots_data = [
        {
            "id": d.id,
            "name": d.name,
            "latitude": d.latitude,
            "longitude": d.longitude,
            "loading_capacity_tons": d.loading_capacity_tons,
            "operating_status": d.operating_status,
        }
        for d in depots
    ]
    from datetime import date as _opt_today
    _mandatory_doc_types = {"RC", "Insurance", "FC", "Permit", "PUC"}

    def _has_expired_mandatory(veh: Vehicle) -> bool:
        today = _opt_today.today()
        return any(
            doc.document_type in _mandatory_doc_types and doc.expiry_date and doc.expiry_date < today
            for doc in (veh.documents or [])
        )

    vehicles_data = []
    for v in vehicles:
        if (
            v.assigned_depot_id not in approved_depot_ids
            or v.status == "Pending Verification"
            or (v.verification_status or "Verified") != "Verified"
            or _has_expired_mandatory(v)
        ):
            continue
        effective_cargo = max(float(v.current_cargo_tons), actual_cargo_by_vehicle.get(v.id, 0.0))
        if effective_cargo >= float(v.max_capacity_tons) - 0.05:
            # Skip vehicles already at or above capacity (avoids chk_vehicle_capacity failure)
            continue
        vehicles_data.append(
            {
                "id": v.id,
                "registration_number": v.registration_number,
                "vehicle_type": v.vehicle_type,
                "max_capacity_tons": v.max_capacity_tons,
                "current_cargo_tons": round(effective_cargo, 3),
                "fuel_efficiency_km_per_l": v.fuel_efficiency_km_per_l,
                "assigned_depot_id": v.assigned_depot_id,
                "status": v.status,
                "verification_status": v.verification_status or "Verified",
                "num_axles": v.num_axles,
                "length_m": v.length_m,
                "width_m": v.width_m,
                "height_m": v.height_m,
            }
        )
    orders_data = [
        {
            "order_id": o.id,
            "order_code": o.order_code,
            "customer_id": o.customer_id,
            "customer_name": o.customer.business_name if o.customer else f"Customer#{o.customer_id}",
            "latitude": o.customer.latitude if o.customer else 0.0,
            "longitude": o.customer.longitude if o.customer else 0.0,
            "goods_id": o.goods_id,
            "goods_name": o.goods.name if o.goods else f"Goods#{o.goods_id}",
            "goods_category": o.goods.category if o.goods else "General Freight",
            "compatible_vehicle_types": o.goods.compatible_vehicle_types if o.goods else None,
            "weight_tons": float(o.requested_qty_tons),
            "priority": o.priority,
            "preferred_depot_id": o.assigned_depot_id,
        }
        for o in orders
        if o.customer is not None
    ]

    ds = DistanceMatrixService(
        osrm_url=s.OSRM_URL,
        enable_osrm=payload.use_osrm or s.ENABLE_OSRM,
        timeout_seconds=s.OSRM_TIMEOUT_SECONDS,
    )
    result = solve_md_cvrp(
        depots=depots_data,
        vehicles=vehicles_data,
        orders=orders_data,
        inventory_by_depot_goods=inv_map,
        distance_service=ds,
        return_to_depot=payload.return_to_depot,
        objective=payload.objective,
        fuel_price_per_liter=s.FUEL_PRICE_PER_LITER,
        driver_cost_per_km=s.DRIVER_COST_PER_KM,
        maintenance_cost_per_km=s.MAINTENANCE_COST_PER_KM,
    )

    opt_run = OptimizationRun(
        run_code=gen_code("OPT"),
        run_type="initial_mdcvrp",
        solver_used=result["solver_used"],
        distance_source=result["distance_source"],
        objective=payload.objective,
        status=result["status"],
        baseline_distance_km=result["baseline_distance_km"],
        total_distance_km=result["total_distance_km"],
        distance_saved_km=result["distance_saved_km"],
        estimated_duration_min=result["estimated_duration_min"],
        estimated_cost=result["estimated_cost"],
        vehicles_used=result["vehicles_used"],
        avg_utilization_pct=result["avg_utilization_pct"],
        return_to_depot=payload.return_to_depot,
        infeasibility_reasons=result["infeasibility_reasons"],
        summary_json={"orders_evaluated": len(orders_data), "unassigned_count": len(result["unassigned_orders"])},
        triggered_by_user_id=current_user.id,
    )
    db.add(opt_run)
    db.flush()

    created_routes = []
    if payload.apply_routes and result["routes"]:
        order_by_id = {o.id: o for o in orders}
        for rdata in result["routes"]:
            veh = vehicles_by_id.get(rdata["vehicle_id"])
            if not veh:
                continue
            rt = Route(
                route_code=gen_code("RTE"),
                optimization_run_id=opt_run.id,
                depot_id=rdata["depot_id"],
                vehicle_id=veh.id,
                status="Active",
                total_distance_km=rdata["total_distance_km"],
                estimated_duration_min=rdata["estimated_duration_min"],
                total_load_tons=rdata["total_load_tons"],
                remaining_capacity_tons=rdata["remaining_capacity_tons"],
                polyline_json=rdata["polyline"],
                current_waypoint_idx=0,
                is_active=True,
            )
            db.add(rt)
            db.flush()
            for st in rdata["stops"]:
                db.add(
                    RouteStop(
                        route_id=rt.id,
                        stop_sequence=st["stop_sequence"],
                        stop_type=st["stop_type"],
                        depot_id=st.get("depot_id"),
                        customer_id=st.get("customer_id"),
                        latitude=st["latitude"],
                        longitude=st["longitude"],
                        planned_load_tons=st["planned_load_tons"],
                        distance_from_prev_km=st["distance_from_prev_km"],
                        eta_minutes=st["eta_minutes"],
                        status="Pending",
                    )
                )

            # Create cargo & delivery records for assigned orders
            for oid in rdata.get("order_ids", []):
                order = order_by_id.get(oid)
                if not order or order.status != "Pending":
                    continue
                order.assigned_depot_id = rdata["depot_id"]
                order.status = "Assigned"
                inv = inv_obj_map.get((rdata["depot_id"], order.goods_id))
                if inv:
                    inv.quantity_tons = round(max(0.0, inv.quantity_tons - order.requested_qty_tons), 2)

                cargo = Cargo(
                    cargo_code=gen_code("CRG"),
                    goods_id=order.goods_id,
                    goods_name=order.goods.name if order.goods else "Cargo",
                    goods_category=order.goods.category if order.goods else "General Freight",
                    quantity=order.requested_qty_tons,
                    weight_tons=order.requested_qty_tons,
                    volume_m3=round((order.goods.unit_volume_m3 if order.goods else 1.0) * order.requested_qty_tons, 2),
                    loading_depot_id=rdata["depot_id"],
                    destination_customer_id=order.customer_id,
                    assigned_vehicle_id=veh.id,
                    order_id=order.id,
                    delivery_status="Assigned",
                )
                db.add(cargo)
                db.flush()
                db.add(
                    Delivery(
                        delivery_code=gen_code("DEL"),
                        order_id=order.id,
                        cargo_id=cargo.id,
                        customer_id=order.customer_id,
                        depot_id=rdata["depot_id"],
                        vehicle_id=veh.id,
                        route_id=rt.id,
                        status="Assigned",
                        quantity_tons=order.requested_qty_tons,
                        delivered_tons=0.0,
                    )
                )

            recompute_vehicle_cargo_weight(db, veh)
            if veh.status in {"Available", "Idle"}:
                veh.status = "In Transit"
                veh.speed_kmh = 44.0
                if rdata["stops"] and len(rdata["stops"]) > 1:
                    veh.current_destination = rdata["stops"][1]["label"]

            db.add(
                VehicleAssignment(
                    vehicle_id=veh.id,
                    driver_id=veh.assigned_driver_id,
                    route_id=rt.id,
                    depot_id=rdata["depot_id"],
                    assignment_type="scheduled",
                    status="Active",
                )
            )
            created_routes.append(_serialize_route(rt))

        db.add(
            Notification(
                target_role="All",
                notif_type="route_update",
                title=f"MD-CVRP Optimization Complete ({opt_run.run_code})",
                message=(
                    f"Generated {len(created_routes)} optimized route(s). "
                    f"Total distance: {result['total_distance_km']:.1f} km "
                    f"(saved {result['distance_saved_km']:.1f} km vs baseline)."
                ),
                entity_type="optimization_run",
                entity_id=opt_run.id,
            )
        )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Optimization could not be applied due to a capacity or data constraint: {exc.orig}",
        ) from exc
    response = {
        "id": opt_run.id,
        "run_code": opt_run.run_code,
        **result,
        "applied": payload.apply_routes and bool(created_routes),
    }
    await ws_manager.broadcast("route_update", {"run_code": opt_run.run_code, "vehicles_used": opt_run.vehicles_used})
    return response


@router.get("/runs")
def list_runs(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    runs = db.query(OptimizationRun).order_by(OptimizationRun.created_at.desc()).limit(25).all()
    return [
        {
            "id": r.id,
            "run_code": r.run_code,
            "run_type": r.run_type,
            "solver_used": r.solver_used,
            "distance_source": r.distance_source,
            "objective": r.objective,
            "status": r.status,
            "baseline_distance_km": round(r.baseline_distance_km, 2),
            "total_distance_km": round(r.total_distance_km, 2),
            "distance_saved_km": round(r.distance_saved_km, 2),
            "estimated_duration_min": round(r.estimated_duration_min, 1),
            "estimated_cost": round(r.estimated_cost, 2),
            "vehicles_used": r.vehicles_used,
            "avg_utilization_pct": round(r.avg_utilization_pct, 1),
            "infeasibility_reasons": r.infeasibility_reasons or [],
            "created_at": r.created_at.isoformat(),
        }
        for r in runs
    ]


@router.get("/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    r = db.query(OptimizationRun).filter(OptimizationRun.id == run_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Optimization run not found.")
    return {
        "id": r.id,
        "run_code": r.run_code,
        "run_type": r.run_type,
        "solver_used": r.solver_used,
        "distance_source": r.distance_source,
        "objective": r.objective,
        "status": r.status,
        "baseline_distance_km": round(r.baseline_distance_km, 2),
        "total_distance_km": round(r.total_distance_km, 2),
        "distance_saved_km": round(r.distance_saved_km, 2),
        "estimated_duration_min": round(r.estimated_duration_min, 1),
        "estimated_cost": round(r.estimated_cost, 2),
        "vehicles_used": r.vehicles_used,
        "avg_utilization_pct": round(r.avg_utilization_pct, 1),
        "infeasibility_reasons": r.infeasibility_reasons or [],
        "created_at": r.created_at.isoformat(),
        "routes": [_serialize_route(rt) for rt in r.routes],
    }


@router.get("/{run_id}/routes")
def get_run_routes(run_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    routes = db.query(Route).filter(Route.optimization_run_id == run_id).all()
    return [_serialize_route(rt) for rt in routes]
