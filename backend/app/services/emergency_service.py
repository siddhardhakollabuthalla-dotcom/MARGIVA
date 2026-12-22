"""Emergency breakdown handling, candidate ranking, cargo redistribution & dynamic re-optimization."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = Path(__file__).resolve().parents[3]
for _p in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from optimization.cargo_redistribution import (  # noqa: E402
    plan_cargo_redistribution,
    validate_manual_redistribution,
)
from optimization.distance_matrix import DistanceMatrixService  # noqa: E402
from optimization.dynamic_optimizer import reoptimize_after_transfer  # noqa: E402
from optimization.emergency_recovery import identify_replacement_candidates  # noqa: E402

from ..config import get_settings
from ..models import (
    Breakdown,
    Cargo,
    CargoTransfer,
    Customer,
    Delivery,
    DeliveryHistory,
    Depot,
    Notification,
    OptimizationRun,
    Route,
    RouteStop,
    Vehicle,
    VehicleAssignment,
    utcnow,
)
from .fleet_service import (
    UNDELIVERED_CARGO_STATUSES,
    gen_code,
    recompute_vehicle_cargo_weight,
    serialize_cargo,
)


def _get_distance_service() -> DistanceMatrixService:
    s = get_settings()
    return DistanceMatrixService(
        osrm_url=s.OSRM_URL,
        enable_osrm=s.ENABLE_OSRM,
        timeout_seconds=s.OSRM_TIMEOUT_SECONDS,
    )


def get_undelivered_cargo_for_vehicle(db: Session, vehicle_id: int) -> List[Cargo]:
    return (
        db.query(Cargo)
        .filter(
            Cargo.assigned_vehicle_id == vehicle_id,
            Cargo.delivery_status.in_(UNDELIVERED_CARGO_STATUSES),
        )
        .order_by(Cargo.id.asc())
        .all()
    )


def report_breakdown(
    db: Session,
    vehicle_id: Optional[int],
    reason: str,
    severity: str = "Critical",
    source: str = "admin",
) -> Dict:
    """
    Execute breakdown detection workflow:
    1. Mark vehicle as Breakdown & stop movement.
    2. Retrieve GPS coordinates, undelivered cargo, and pending destinations.
    3. Record Breakdown incident & generate emergency Notification.
    4. NEVER transfer goods automatically — awaits manager confirmation!
    """
    if vehicle_id is not None:
        vehicle = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
        if not vehicle:
            raise HTTPException(status_code=404, detail="Vehicle not found.")
    else:
        # Pick an active loaded truck (prefer AP39TA5699 if active for demo consistency)
        vehicle = (
            db.query(Vehicle)
            .filter(
                Vehicle.registration_number == "AP39TA5699",
                Vehicle.status.in_(["In Transit", "Delivering", "Assigned", "Loading"]),
            )
            .first()
        )
        if not vehicle:
            vehicle = (
                db.query(Vehicle)
                .filter(
                    Vehicle.status.in_(["In Transit", "Delivering", "Assigned", "Loading"]),
                    Vehicle.current_cargo_tons > 0,
                )
                .order_by(Vehicle.current_cargo_tons.desc())
                .first()
            )
        if not vehicle:
            raise HTTPException(
                status_code=400,
                detail="No active loaded truck available to simulate breakdown.",
            )

    if vehicle.status == "Breakdown":
        existing = (
            db.query(Breakdown)
            .filter(Breakdown.vehicle_id == vehicle.id, Breakdown.status != "Recovered")
            .order_by(Breakdown.reported_at.desc())
            .first()
        )
        if existing:
            return serialize_breakdown(db, existing)

    # Stop vehicle immediately
    vehicle.status = "Breakdown"
    vehicle.speed_kmh = 0.0

    # Mark its active route as Disrupted
    active_route = (
        db.query(Route)
        .filter(Route.vehicle_id == vehicle.id, Route.is_active.is_(True))
        .first()
    )
    if active_route:
        active_route.status = "Disrupted"

    cargo_items = get_undelivered_cargo_for_vehicle(db, vehicle.id)
    for c in cargo_items:
        c.delivery_status = "Awaiting Transfer"

    # Mark undelivered deliveries as Delayed (never touch already Delivered ones!)
    pending_deliveries = (
        db.query(Delivery)
        .filter(
            Delivery.vehicle_id == vehicle.id,
            Delivery.status.in_(["Assigned", "Loading", "In Transit", "Arrived", "Reassigned"]),
        )
        .all()
    )
    for d in pending_deliveries:
        prev = d.status
        d.status = "Delayed"
        d.delay_reason = f"Vehicle {vehicle.registration_number} breakdown: {reason}"
        db.add(
            DeliveryHistory(
                delivery_id=d.id,
                previous_status=prev,
                new_status="Delayed",
                vehicle_id=vehicle.id,
                notes=d.delay_reason,
            )
        )

    undelivered_weight = round(sum(float(c.weight_tons) for c in cargo_items), 3)
    pending_customer_ids = {c.destination_customer_id for c in cargo_items}

    breakdown = Breakdown(
        incident_code=gen_code("BRK"),
        vehicle_id=vehicle.id,
        driver_id=vehicle.assigned_driver_id,
        latitude=vehicle.latitude,
        longitude=vehicle.longitude,
        severity=severity,
        reason=reason,
        reported_by_source=source,
        status="Active",
        undelivered_weight_tons=undelivered_weight,
        pending_destinations_count=len(pending_customer_ids),
    )
    db.add(breakdown)
    db.flush()

    notif = Notification(
        target_role="All",
        notif_type="emergency",
        title=f"EMERGENCY: Breakdown on {vehicle.registration_number}",
        message=(
            f"{vehicle.registration_number} stopped at ({vehicle.latitude:.4f}, {vehicle.longitude:.4f}). "
            f"{undelivered_weight:.1f}t undelivered cargo across {len(pending_customer_ids)} customer stop(s). "
            f"Manager confirmation required for cargo transfer."
        ),
        entity_type="breakdown",
        entity_id=breakdown.id,
    )
    db.add(notif)
    db.commit()
    db.refresh(breakdown)
    return serialize_breakdown(db, breakdown)


def find_candidates_for_vehicle(db: Session, vehicle_id: int) -> Dict:
    """Rank suitable nearby replacement trucks for a broken vehicle."""
    broken = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not broken:
        raise HTTPException(status_code=404, detail="Vehicle not found.")

    cargo_items = get_undelivered_cargo_for_vehicle(db, vehicle_id)
    items_payload = [
        {
            "id": c.id,
            "goods_name": c.goods_name,
            "goods_category": c.goods_category,
            "weight_tons": c.weight_tons,
            "compatible_vehicle_types": (c.goods.compatible_vehicle_types if c.goods else None),
        }
        for c in cargo_items
    ]

    all_vehicles = db.query(Vehicle).all()
    veh_payload = [
        {
            "id": v.id,
            "registration_number": v.registration_number,
            "vehicle_type": v.vehicle_type,
            "status": v.status,
            "assigned_depot_id": v.assigned_depot_id,
            "driver_name": v.driver.full_name if v.driver else None,
            "latitude": v.latitude,
            "longitude": v.longitude,
            "max_capacity_tons": v.max_capacity_tons,
            "current_cargo_tons": v.current_cargo_tons,
        }
        for v in all_vehicles
    ]

    result = identify_replacement_candidates(
        broken_vehicle={
            "id": broken.id,
            "registration_number": broken.registration_number,
            "latitude": broken.latitude,
            "longitude": broken.longitude,
        },
        undelivered_items=items_payload,
        all_vehicles=veh_payload,
        distance_service=_get_distance_service(),
    )

    # Record candidate identification timestamp on active breakdown
    bd = (
        db.query(Breakdown)
        .filter(Breakdown.vehicle_id == vehicle_id, Breakdown.status != "Recovered")
        .order_by(Breakdown.reported_at.desc())
        .first()
    )
    if bd:
        if bd.candidates_identified_at is None:
            bd.candidates_identified_at = utcnow()
        if bd.status == "Active":
            bd.status = "Candidates Identified"
        db.commit()

    return result


def propose_redistribution(db: Session, breakdown_id: int) -> Dict:
    """Compute a proposed (non-committed) cargo redistribution plan."""
    bd = db.query(Breakdown).filter(Breakdown.id == breakdown_id).first()
    if not bd:
        raise HTTPException(status_code=404, detail="Breakdown incident not found.")

    broken = db.query(Vehicle).filter(Vehicle.id == bd.vehicle_id).first()
    cargo_items = get_undelivered_cargo_for_vehicle(db, broken.id)
    cand_result = find_candidates_for_vehicle(db, broken.id)

    cargo_payload = [
        {
            "id": c.id,
            "cargo_code": c.cargo_code,
            "goods_name": c.goods_name,
            "goods_category": c.goods_category,
            "weight_tons": c.weight_tons,
            "destination_customer_id": c.destination_customer_id,
            "destination_customer_name": c.destination_customer.business_name if c.destination_customer else None,
            "compatible_vehicle_types": (c.goods.compatible_vehicle_types if c.goods else None),
        }
        for c in cargo_items
    ]

    plan = plan_cargo_redistribution(
        broken_vehicle={
            "id": broken.id,
            "registration_number": broken.registration_number,
        },
        cargo_items=cargo_payload,
        candidates=cand_result["candidates"],
    )

    bd.status = "Transfer Pending" if plan["proposed_transfers"] else "Unresolved"
    db.commit()

    plan["breakdown_id"] = bd.id
    plan["incident_code"] = bd.incident_code
    plan["requires_confirmation"] = True
    plan["candidates"] = cand_result["candidates"]
    return plan


def confirm_cargo_transfer(
    db: Session,
    breakdown_id: int,
    transfers: List[Dict],
    approved_by_user_id: Optional[int],
    notes: Optional[str] = None,
) -> Dict:
    """
    Atomically validate and execute manager-confirmed cargo transfers.
    Preserves cargo conservation, updates vehicle loads, handles partial splits,
    and writes immutable CargoTransfer audit records.
    """
    bd = db.query(Breakdown).filter(Breakdown.id == breakdown_id).first()
    if not bd:
        raise HTTPException(status_code=404, detail="Breakdown incident not found.")
    if not transfers:
        raise HTTPException(status_code=400, detail="At least one cargo transfer allocation is required.")

    broken = db.query(Vehicle).filter(Vehicle.id == bd.vehicle_id).first()
    cargo_rows = get_undelivered_cargo_for_vehicle(db, broken.id)
    cargo_by_id = {c.id: c for c in cargo_rows}
    all_vehicles = {v.id: v for v in db.query(Vehicle).all()}

    cargo_map_payload = {
        c.id: {
            "id": c.id,
            "goods_name": c.goods_name,
            "goods_category": c.goods_category,
            "weight_tons": c.weight_tons,
            "compatible_vehicle_types": c.goods.compatible_vehicle_types if c.goods else None,
        }
        for c in cargo_rows
    }
    vehicle_map_payload = {
        v.id: {
            "id": v.id,
            "registration_number": v.registration_number,
            "vehicle_type": v.vehicle_type,
            "status": v.status,
            "max_capacity_tons": v.max_capacity_tons,
            "current_cargo_tons": v.current_cargo_tons,
        }
        for v in all_vehicles.values()
    }

    ok, errors = validate_manual_redistribution(transfers, cargo_map_payload, vehicle_map_payload)
    if not ok:
        raise HTTPException(status_code=400, detail={"message": "Transfer validation failed.", "errors": errors})

    # Group transfers by cargo_id to handle full vs split transfers accurately
    grouped: Dict[int, List[Dict]] = {}
    for t in transfers:
        grouped.setdefault(int(t["cargo_id"]), []).append(t)

    committed_records: List[Dict] = []
    affected_vehicle_ids = set()
    now = utcnow()

    for cid, allocs in grouped.items():
        orig_cargo = cargo_by_id[cid]
        orig_delivery = (
            db.query(Delivery)
            .filter(Delivery.cargo_id == orig_cargo.id, Delivery.status != "Delivered")
            .first()
        )
        total_alloc = sum(float(a["weight_tons"]) for a in allocs)
        is_full_single = len(allocs) == 1 and abs(total_alloc - float(orig_cargo.weight_tons)) < 0.01

        if is_full_single:
            to_vid = int(allocs[0]["to_vehicle_id"])
            to_veh = all_vehicles[to_vid]
            affected_vehicle_ids.add(to_vid)

            orig_cargo.assigned_vehicle_id = to_vid
            orig_cargo.delivery_status = "Reassigned"

            if orig_delivery:
                prev_status = orig_delivery.status
                orig_delivery.vehicle_id = to_vid
                orig_delivery.status = "Reassigned"
                db.add(
                    DeliveryHistory(
                        delivery_id=orig_delivery.id,
                        previous_status=prev_status,
                        new_status="Reassigned",
                        vehicle_id=to_vid,
                        changed_by_user_id=approved_by_user_id,
                        notes=f"Transferred from {broken.registration_number} to {to_veh.registration_number}",
                    )
                )

            xfer = CargoTransfer(
                transfer_code=gen_code("XFR"),
                breakdown_id=bd.id,
                cargo_id=orig_cargo.id,
                from_vehicle_id=broken.id,
                to_vehicle_id=to_vid,
                transferred_weight_tons=round(float(orig_cargo.weight_tons), 3),
                destination_customer_id=orig_cargo.destination_customer_id,
                status="Confirmed",
                approved_by_user_id=approved_by_user_id,
                notes=notes,
                confirmed_at=now,
            )
            db.add(xfer)
            committed_records.append(
                {
                    "cargo_id": orig_cargo.id,
                    "goods_name": orig_cargo.goods_name,
                    "from_registration": broken.registration_number,
                    "to_registration": to_veh.registration_number,
                    "weight_tons": round(float(orig_cargo.weight_tons), 3),
                    "is_split": False,
                }
            )
        else:
            # Split cargo record across multiple receiving trucks (preserve exact total weight & destination)
            remaining_orig = float(orig_cargo.weight_tons)
            orig_ratio_qty = float(orig_cargo.quantity) / max(remaining_orig, 1e-6)
            orig_ratio_vol = float(orig_cargo.volume_m3) / max(remaining_orig, 1e-6)

            for idx, alloc in enumerate(allocs):
                w = round(float(alloc["weight_tons"]), 3)
                to_vid = int(alloc["to_vehicle_id"])
                to_veh = all_vehicles[to_vid]
                affected_vehicle_ids.add(to_vid)

                if idx == 0 and total_alloc >= remaining_orig - 0.01:
                    # Reuse original cargo row for first split chunk
                    orig_cargo.assigned_vehicle_id = to_vid
                    orig_cargo.weight_tons = w
                    orig_cargo.quantity = round(w * orig_ratio_qty, 2)
                    orig_cargo.volume_m3 = round(w * orig_ratio_vol, 2)
                    orig_cargo.delivery_status = "Reassigned"
                    target_cargo_id = orig_cargo.id
                    if orig_delivery:
                        prev_s = orig_delivery.status
                        orig_delivery.vehicle_id = to_vid
                        orig_delivery.quantity_tons = w
                        orig_delivery.status = "Reassigned"
                        db.add(
                            DeliveryHistory(
                                delivery_id=orig_delivery.id,
                                previous_status=prev_s,
                                new_status="Reassigned",
                                vehicle_id=to_vid,
                                changed_by_user_id=approved_by_user_id,
                                notes=f"Split transfer ({w:.2f}t) from {broken.registration_number} to {to_veh.registration_number}",
                            )
                        )
                else:
                    # Create linked child cargo & delivery row for additional split portion
                    split_cargo = Cargo(
                        cargo_code=gen_code("CRG"),
                        goods_id=orig_cargo.goods_id,
                        goods_name=orig_cargo.goods_name,
                        goods_category=orig_cargo.goods_category,
                        quantity=round(w * orig_ratio_qty, 2),
                        weight_tons=w,
                        volume_m3=round(w * orig_ratio_vol, 2),
                        loading_depot_id=orig_cargo.loading_depot_id,
                        destination_customer_id=orig_cargo.destination_customer_id,
                        assigned_vehicle_id=to_vid,
                        order_id=orig_cargo.order_id,
                        delivery_status="Reassigned",
                    )
                    db.add(split_cargo)
                    db.flush()
                    target_cargo_id = split_cargo.id

                    split_delivery = Delivery(
                        delivery_code=gen_code("DEL"),
                        order_id=orig_cargo.order_id,
                        cargo_id=split_cargo.id,
                        customer_id=orig_cargo.destination_customer_id,
                        depot_id=orig_cargo.loading_depot_id,
                        vehicle_id=to_vid,
                        status="Reassigned",
                        quantity_tons=w,
                        delivered_tons=0.0,
                        planned_delivery_time=orig_delivery.planned_delivery_time if orig_delivery else None,
                    )
                    db.add(split_delivery)
                    db.flush()
                    db.add(
                        DeliveryHistory(
                            delivery_id=split_delivery.id,
                            previous_status="Delayed",
                            new_status="Reassigned",
                            vehicle_id=to_vid,
                            changed_by_user_id=approved_by_user_id,
                            notes=f"Split transfer ({w:.2f}t) from {broken.registration_number} to {to_veh.registration_number}",
                        )
                    )

                xfer = CargoTransfer(
                    transfer_code=gen_code("XFR"),
                    breakdown_id=bd.id,
                    cargo_id=target_cargo_id,
                    from_vehicle_id=broken.id,
                    to_vehicle_id=to_vid,
                    transferred_weight_tons=w,
                    destination_customer_id=orig_cargo.destination_customer_id,
                    status="Confirmed",
                    approved_by_user_id=approved_by_user_id,
                    notes=notes or "Split cargo redistribution confirmed",
                    confirmed_at=now,
                )
                db.add(xfer)
                committed_records.append(
                    {
                        "cargo_id": target_cargo_id,
                        "goods_name": orig_cargo.goods_name,
                        "from_registration": broken.registration_number,
                        "to_registration": to_veh.registration_number,
                        "weight_tons": w,
                        "is_split": True,
                    }
                )

            if total_alloc < remaining_orig - 0.01:
                orig_cargo.weight_tons = round(remaining_orig - total_alloc, 3)
                orig_cargo.quantity = round(orig_cargo.weight_tons * orig_ratio_qty, 2)
                orig_cargo.volume_m3 = round(orig_cargo.weight_tons * orig_ratio_vol, 2)

    # Flush reassigned cargo rows so recompute queries see the updated state immediately
    db.flush()
    recompute_vehicle_cargo_weight(db, broken)
    for vid in affected_vehicle_ids:
        rv = all_vehicles[vid]
        recompute_vehicle_cargo_weight(db, rv)
        if rv.status in {"Available", "Idle"}:
            rv.status = "Assigned"
        db.add(
            VehicleAssignment(
                vehicle_id=vid,
                driver_id=rv.assigned_driver_id,
                depot_id=rv.assigned_depot_id,
                assignment_type="emergency_replacement",
                status="Active",
            )
        )

    bd.undelivered_weight_tons = round(broken.current_cargo_tons, 3)
    bd.status = "Recovered" if broken.current_cargo_tons <= 0.05 else "Transfer Pending"
    if bd.status == "Recovered":
        bd.recovered_at = now

    db.add(
        Notification(
            target_role="All",
            notif_type="success",
            title=f"Cargo Transfer Confirmed ({bd.incident_code})",
            message=(
                f"Transferred {sum(r['weight_tons'] for r in committed_records):.1f}t from "
                f"{broken.registration_number} to {len(affected_vehicle_ids)} replacement truck(s)."
            ),
            entity_type="breakdown",
            entity_id=bd.id,
        )
    )
    db.commit()

    return {
        "breakdown_id": bd.id,
        "incident_code": bd.incident_code,
        "status": bd.status,
        "broken_vehicle_remaining_tons": round(broken.current_cargo_tons, 3),
        "affected_vehicle_ids": sorted(affected_vehicle_ids),
        "transfers_committed": committed_records,
    }


def reoptimize_after_breakdown(
    db: Session,
    breakdown_id: int,
    user_id: Optional[int] = None,
    return_to_depot: bool = True,
) -> Dict:
    """Dynamically recalculate optimal routes for replacement vehicles after confirmed transfer."""
    s = get_settings()
    bd = db.query(Breakdown).filter(Breakdown.id == breakdown_id).first()
    if not bd:
        raise HTTPException(status_code=404, detail="Breakdown incident not found.")

    transfers = (
        db.query(CargoTransfer)
        .filter(CargoTransfer.breakdown_id == bd.id, CargoTransfer.status == "Confirmed")
        .all()
    )
    if not transfers:
        raise HTTPException(
            status_code=400,
            detail="No confirmed cargo transfers found. Please confirm cargo transfer before re-optimizing routes.",
        )

    affected_ids = sorted({t.to_vehicle_id for t in transfers})
    affected_vehicles = db.query(Vehicle).filter(Vehicle.id.in_(affected_ids)).all()
    depots = db.query(Depot).all()
    depot_locs = {d.id: (d.latitude, d.longitude) for d in depots}

    # Build pending customer stop list per affected vehicle (never include Delivered!)
    veh_pending_stops: Dict[int, List[Dict]] = {}
    for v in affected_vehicles:
        pending_cargo = get_undelivered_cargo_for_vehicle(db, v.id)
        stops_list: List[Dict] = []
        for c in pending_cargo:
            cust = db.query(Customer).filter(Customer.id == c.destination_customer_id).first()
            if not cust:
                continue
            stops_list.append(
                {
                    "customer_id": cust.id,
                    "label": cust.business_name,
                    "latitude": cust.latitude,
                    "longitude": cust.longitude,
                    "planned_load_tons": c.weight_tons,
                }
            )
        veh_pending_stops[v.id] = stops_list

    # Capture old active route distance for comparison
    old_route_km = 0.0
    for vid in affected_ids:
        r = db.query(Route).filter(Route.vehicle_id == vid, Route.is_active.is_(True)).first()
        if r:
            old_route_km += float(r.total_distance_km)

    veh_dicts = [
        {
            "id": v.id,
            "registration_number": v.registration_number,
            "assigned_depot_id": v.assigned_depot_id,
            "latitude": v.latitude,
            "longitude": v.longitude,
            "max_capacity_tons": v.max_capacity_tons,
            "current_cargo_tons": v.current_cargo_tons,
            "fuel_efficiency_km_per_l": v.fuel_efficiency_km_per_l,
        }
        for v in affected_vehicles
    ]

    result = reoptimize_after_transfer(
        breakdown_location=(bd.latitude, bd.longitude),
        affected_vehicles=veh_dicts,
        vehicle_pending_stops=veh_pending_stops,
        depot_locations=depot_locs,
        distance_service=_get_distance_service(),
        return_to_depot=return_to_depot,
        fuel_price_per_liter=s.FUEL_PRICE_PER_LITER,
        driver_cost_per_km=s.DRIVER_COST_PER_KM,
        maintenance_cost_per_km=s.MAINTENANCE_COST_PER_KM,
    )

    additional_km = round(max(0.0, result["total_distance_km"] - old_route_km), 2)
    avg_cost_per_km = (s.FUEL_PRICE_PER_LITER / s.DEFAULT_FUEL_EFFICIENCY_KM_PER_L) + s.DRIVER_COST_PER_KM + s.MAINTENANCE_COST_PER_KM
    additional_cost = round(additional_km * avg_cost_per_km, 2)

    opt_run = OptimizationRun(
        run_code=gen_code("REOPT"),
        run_type="dynamic_reoptimization",
        solver_used="Dynamic Nearest-Neighbor + 2-Opt Recovery Solver",
        distance_source=result["distance_source"],
        objective="min_distance",
        status="optimal",
        baseline_distance_km=round(old_route_km, 2),
        total_distance_km=result["total_distance_km"],
        distance_saved_km=0.0,
        estimated_duration_min=result["estimated_duration_min"],
        estimated_cost=result["estimated_cost"],
        vehicles_used=len(result["routes"]),
        avg_utilization_pct=round(
            sum((r["total_load_tons"] / max(v.max_capacity_tons, 1.0)) * 100.0 for r, v in zip(result["routes"], affected_vehicles))
            / max(len(result["routes"]), 1),
            1,
        ),
        return_to_depot=return_to_depot,
        triggered_by_user_id=user_id,
        summary_json={"breakdown_id": bd.id, "incident_code": bd.incident_code, "additional_distance_km": additional_km},
    )
    db.add(opt_run)
    db.flush()

    created_routes: List[Dict] = []
    for rdata in result["routes"]:
        vid = rdata["vehicle_id"]
        # Deactivate prior routes for this vehicle
        db.query(Route).filter(Route.vehicle_id == vid, Route.is_active.is_(True)).update({"is_active": False, "status": "Reassigned"})
        new_route = Route(
            route_code=gen_code("RTE"),
            optimization_run_id=opt_run.id,
            depot_id=rdata["depot_id"],
            vehicle_id=vid,
            status="Active",
            total_distance_km=rdata["total_distance_km"],
            estimated_duration_min=rdata["estimated_duration_min"],
            total_load_tons=rdata["total_load_tons"],
            remaining_capacity_tons=rdata["remaining_capacity_tons"],
            polyline_json=rdata["polyline"],
            current_waypoint_idx=0,
            is_active=True,
        )
        db.add(new_route)
        db.flush()

        for stop in rdata["stops"]:
            db.add(
                RouteStop(
                    route_id=new_route.id,
                    stop_sequence=stop["stop_sequence"],
                    stop_type=stop["stop_type"],
                    depot_id=stop.get("depot_id"),
                    customer_id=stop.get("customer_id"),
                    latitude=stop["latitude"],
                    longitude=stop["longitude"],
                    planned_load_tons=stop["planned_load_tons"],
                    distance_from_prev_km=stop["distance_from_prev_km"],
                    eta_minutes=stop["eta_minutes"],
                    status="Pending",
                )
            )

        veh = db.query(Vehicle).filter(Vehicle.id == vid).first()
        if veh:
            veh.status = "In Transit"
            veh.speed_kmh = 46.0
            veh.current_destination = "Emergency Cargo Transfer Site"

        # Link reassigned deliveries to the new route
        db.query(Delivery).filter(
            Delivery.vehicle_id == vid,
            Delivery.status.in_(["Reassigned", "Assigned", "Delayed", "In Transit"]),
        ).update({"route_id": new_route.id, "status": "In Transit"})

        created_routes.append(
            {
                "route_id": new_route.id,
                "route_code": new_route.route_code,
                **rdata,
            }
        )

    bd.additional_distance_km = additional_km
    bd.additional_cost_estimate = additional_cost
    bd.status = "Recovered"
    bd.recovered_at = bd.recovered_at or utcnow()

    db.add(
        Notification(
            target_role="All",
            notif_type="route_update",
            title=f"Routes Dynamically Re-Optimized ({bd.incident_code})",
            message=(
                f"{len(created_routes)} recovery route(s) activated. "
                f"Additional distance: +{additional_km:.1f} km (est. cost ₹{additional_cost:,.0f})."
            ),
            entity_type="breakdown",
            entity_id=bd.id,
        )
    )
    db.commit()

    return {
        "optimization_run_id": opt_run.id,
        "run_code": opt_run.run_code,
        "breakdown_id": bd.id,
        "incident_code": bd.incident_code,
        "distance_source": result["distance_source"],
        "total_distance_km": result["total_distance_km"],
        "additional_distance_km": additional_km,
        "additional_cost_estimate": additional_cost,
        "routes": created_routes,
    }


def serialize_breakdown(db: Session, bd: Breakdown) -> Dict:
    cargo_items = get_undelivered_cargo_for_vehicle(db, bd.vehicle_id)
    pending_dests = []
    seen = set()
    for c in cargo_items:
        if c.destination_customer_id not in seen and c.destination_customer:
            seen.add(c.destination_customer_id)
            pending_dests.append(
                {
                    "customer_id": c.destination_customer_id,
                    "business_name": c.destination_customer.business_name,
                    "address": c.destination_customer.address,
                    "latitude": c.destination_customer.latitude,
                    "longitude": c.destination_customer.longitude,
                }
            )
    return {
        "id": bd.id,
        "incident_code": bd.incident_code,
        "vehicle_id": bd.vehicle_id,
        "registration_number": bd.vehicle.registration_number if bd.vehicle else None,
        "vehicle_type": bd.vehicle.vehicle_type if bd.vehicle else None,
        "driver_name": bd.driver.full_name if bd.driver else None,
        "driver_phone": bd.driver.phone if bd.driver else None,
        "latitude": round(bd.latitude, 6),
        "longitude": round(bd.longitude, 6),
        "severity": bd.severity,
        "reason": bd.reason,
        "reported_by_source": bd.reported_by_source,
        "status": bd.status,
        "undelivered_weight_tons": round(bd.undelivered_weight_tons, 2),
        "pending_destinations_count": len(pending_dests) or bd.pending_destinations_count,
        "pending_destinations": pending_dests,
        "remaining_cargo": [serialize_cargo(c) for c in cargo_items],
        "candidates_identified_at": bd.candidates_identified_at.isoformat() if bd.candidates_identified_at else None,
        "recovered_at": bd.recovered_at.isoformat() if bd.recovered_at else None,
        "additional_distance_km": round(bd.additional_distance_km, 2),
        "additional_cost_estimate": round(bd.additional_cost_estimate, 2),
        "reported_at": bd.reported_at.isoformat() if bd.reported_at else None,
    }
