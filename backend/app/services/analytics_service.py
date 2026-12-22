"""Real database-driven dashboard statistics, analytics & CSV/Excel/PDF exports."""

from __future__ import annotations

import csv
import io
from typing import Dict, List

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from ..config import get_settings
from ..models import (
    Breakdown,
    Cargo,
    CargoTransfer,
    Customer,
    Delivery,
    Depot,
    Notification,
    OptimizationRun,
    Route,
    Vehicle,
)
from .fleet_service import UNDELIVERED_CARGO_STATUSES


def compute_dashboard_summary(db: Session) -> Dict:
    s = get_settings()
    vehicles = db.query(Vehicle).all()
    depots_count = db.query(func.count(Depot.id)).scalar() or 0
    customers_count = db.query(func.count(Customer.id)).scalar() or 0
    deliveries_status = db.query(Delivery.status).all()
    cargo_rows = db.query(Cargo.goods_category, Cargo.weight_tons, Cargo.delivery_status).all()
    active_route_distances = [
        float(r[0] or 0.0)
        for r in db.query(Route.total_distance_km).filter(Route.is_active.is_(True)).all()
    ]
    open_breakdowns_count = (
        db.query(func.count(Breakdown.id)).filter(Breakdown.status != "Recovered").scalar() or 0
    )
    latest_run = db.query(OptimizationRun).order_by(OptimizationRun.created_at.desc()).first()

    total_trucks = len(vehicles)
    active_trucks = sum(1 for v in vehicles if v.status in {"Assigned", "Loading", "In Transit", "Delivering"})
    available_trucks = sum(1 for v in vehicles if v.status in {"Available", "Idle"})
    maintenance_trucks = sum(1 for v in vehicles if v.status == "Under Maintenance")
    breakdown_trucks = sum(1 for v in vehicles if v.status == "Breakdown")

    total_max_cap = sum(float(v.max_capacity_tons) for v in vehicles)
    total_current_cargo = sum(float(v.current_cargo_tons) for v in vehicles)
    utilization_pct = round((total_current_cargo / total_max_cap) * 100.0, 1) if total_max_cap > 0 else 0.0

    total_deliveries = len(deliveries_status)
    completed_deliveries = sum(1 for (st,) in deliveries_status if st == "Delivered")
    pending_deliveries = sum(1 for (st,) in deliveries_status if st not in {"Delivered", "Cancelled"})

    total_distance_km = round(
        sum(float(v.total_distance_km) for v in vehicles) + sum(active_route_distances),
        2,
    )
    avg_eff = (
        sum(float(v.fuel_efficiency_km_per_l) for v in vehicles) / total_trucks
        if total_trucks > 0
        else s.DEFAULT_FUEL_EFFICIENCY_KM_PER_L
    )
    fuel_cost = (total_distance_km / max(avg_eff, 0.5)) * s.FUEL_PRICE_PER_LITER
    estimated_cost = round(fuel_cost + total_distance_km * (s.DRIVER_COST_PER_KM + s.MAINTENANCE_COST_PER_KM), 2)

    # Vehicle status distribution chart
    status_counts: Dict[str, int] = {}
    for v in vehicles:
        status_counts[v.status] = status_counts.get(v.status, 0) + 1

    # Cargo category distribution chart
    cargo_by_cat: Dict[str, float] = {}
    for goods_category, weight_tons, delivery_status in cargo_rows:
        if delivery_status in UNDELIVERED_CARGO_STATUSES or delivery_status == "Delivered":
            cargo_by_cat[goods_category] = round(cargo_by_cat.get(goods_category, 0.0) + float(weight_tons), 2)

    # Utilization by vehicle chart
    veh_util = [
        {
            "registration_number": v.registration_number,
            "current_cargo_tons": round(v.current_cargo_tons, 2),
            "remaining_capacity_tons": v.remaining_capacity_tons,
            "max_capacity_tons": round(v.max_capacity_tons, 2),
            "utilization_pct": round((v.current_cargo_tons / v.max_capacity_tons) * 100.0, 1)
            if v.max_capacity_tons > 0
            else 0.0,
            "status": v.status,
        }
        for v in vehicles
    ]

    recent_notifs = (
        db.query(Notification).order_by(Notification.created_at.desc()).limit(10).all()
    )
    recent_deliveries = (
        db.query(Delivery)
        .options(
            joinedload(Delivery.customer),
            joinedload(Delivery.vehicle),
            joinedload(Delivery.cargo),
        )
        .order_by(Delivery.updated_at.desc())
        .limit(8)
        .all()
    )

    return {
        "kpis": {
            "total_trucks": total_trucks,
            "active_trucks": active_trucks,
            "available_trucks": available_trucks,
            "maintenance_trucks": maintenance_trucks,
            "breakdown_trucks": breakdown_trucks,
            "total_depots": depots_count,
            "total_customers": customers_count,
            "total_deliveries": total_deliveries,
            "pending_deliveries": pending_deliveries,
            "completed_deliveries": completed_deliveries,
            "total_cargo_tons": round(total_current_cargo, 2),
            "total_capacity_tons": round(total_max_cap, 2),
            "capacity_utilization_pct": utilization_pct,
            "total_distance_km": total_distance_km,
            "estimated_cost": estimated_cost,
            "distance_saved_km": round(latest_run.distance_saved_km, 2) if latest_run else 0.0,
            "open_emergencies": open_breakdowns_count,
        },
        "data_quality_note": (
            "GPS positions are simulated for demo mode. Fuel and transportation costs are "
            "estimated from route distance and configured rate parameters."
        ),
        "charts": {
            "vehicle_status": [{"name": k, "value": v} for k, v in status_counts.items()],
            "cargo_distribution": [{"name": k, "tons": v} for k, v in cargo_by_cat.items()],
            "vehicle_utilization": veh_util,
        },
        "recent_notifications": [
            {
                "id": n.id,
                "notif_type": n.notif_type,
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in recent_notifs
        ],
        "recent_deliveries": [
            {
                "id": d.id,
                "delivery_code": d.delivery_code,
                "customer_name": d.customer.business_name if d.customer else None,
                "vehicle_registration": d.vehicle.registration_number if d.vehicle else None,
                "goods_name": d.cargo.goods_name if d.cargo else None,
                "quantity_tons": round(d.quantity_tons, 2),
                "status": d.status,
                "updated_at": d.updated_at.isoformat(),
            }
            for d in recent_deliveries
        ],
    }


def compute_full_analytics(db: Session) -> Dict:
    s = get_settings()
    vehicles = db.query(Vehicle).all()
    depots = db.query(Depot).all()
    cargo_all = db.query(Cargo).options(joinedload(Cargo.loading_depot)).all()
    routes = db.query(Route).all()
    opt_runs = db.query(OptimizationRun).order_by(OptimizationRun.created_at.desc()).all()
    breakdowns = db.query(Breakdown).all()
    transfers = db.query(CargoTransfer).all()

    n_veh = len(vehicles) or 1
    active_count = sum(1 for v in vehicles if v.status in {"Assigned", "Loading", "In Transit", "Delivering"})
    avail_count = sum(1 for v in vehicles if v.status in {"Available", "Idle"})
    avg_util = round(
        sum((v.current_cargo_tons / max(v.max_capacity_tons, 1.0)) * 100.0 for v in vehicles) / n_veh, 1
    )

    # Cargo analytics
    cat_totals: Dict[str, float] = {}
    depot_totals: Dict[str, float] = {}
    undelivered_tons = 0.0
    delivered_tons = 0.0
    for c in cargo_all:
        w = float(c.weight_tons)
        cat_totals[c.goods_category] = round(cat_totals.get(c.goods_category, 0.0) + w, 2)
        dname = c.loading_depot.name if c.loading_depot else f"Depot #{c.loading_depot_id}"
        depot_totals[dname] = round(depot_totals.get(dname, 0.0) + w, 2)
        if c.delivery_status == "Delivered":
            delivered_tons += w
        elif c.delivery_status != "Cancelled":
            undelivered_tons += w

    # Route analytics
    active_routes = [r for r in routes if r.is_active]
    total_route_km = round(sum(float(r.total_distance_km) for r in active_routes), 2)
    avg_route_km = round(total_route_km / max(len(active_routes), 1), 2)
    total_saved_km = round(sum(float(r.distance_saved_km) for r in opt_runs if r.run_type == "initial_mdcvrp"), 2)
    veh_dist = [
        {
            "registration_number": v.registration_number,
            "distance_km": round(
                float(v.total_distance_km)
                + sum(float(r.total_distance_km) for r in active_routes if r.vehicle_id == v.id),
                2,
            ),
            "cargo_tons": round(float(v.current_cargo_tons), 2),
        }
        for v in vehicles
    ]

    # Emergency analytics (guard naive vs timezone-aware datetimes across SQLite/PostgreSQL)
    def _diff_min(later, earlier) -> float:
        a = later.replace(tzinfo=None) if getattr(later, "tzinfo", None) else later
        b = earlier.replace(tzinfo=None) if getattr(earlier, "tzinfo", None) else earlier
        return max(0.0, (a - b).total_seconds() / 60.0)

    id_times: List[float] = []
    rec_times: List[float] = []
    for bd in breakdowns:
        if bd.candidates_identified_at and bd.reported_at:
            id_times.append(_diff_min(bd.candidates_identified_at, bd.reported_at))
        if bd.recovered_at and bd.reported_at:
            rec_times.append(_diff_min(bd.recovered_at, bd.reported_at))
    additional_bd_km = round(sum(float(b.additional_distance_km) for b in breakdowns), 2)

    # Cost analytics (clearly flagged as estimates)
    avg_eff = sum(float(v.fuel_efficiency_km_per_l) for v in vehicles) / n_veh
    fuel_cost = round((total_route_km / max(avg_eff, 0.5)) * s.FUEL_PRICE_PER_LITER, 2)
    driver_maint_cost = round(total_route_km * (s.DRIVER_COST_PER_KM + s.MAINTENANCE_COST_PER_KM), 2)
    total_cost = round(fuel_cost + driver_maint_cost, 2)
    cost_per_km = round(total_cost / total_route_km, 2) if total_route_km > 0 else round(
        (s.FUEL_PRICE_PER_LITER / max(avg_eff, 0.5)) + s.DRIVER_COST_PER_KM + s.MAINTENANCE_COST_PER_KM, 2
    )
    est_savings = round(total_saved_km * cost_per_km, 2)

    return {
        "measurement_notice": {
            "actual_db_metrics": [
                "fleet_size", "cargo_totals", "breakdown_count", "successful_transfers", "delivery_counts"
            ],
            "simulated_or_estimated_metrics": [
                "fuel_cost", "transportation_cost", "cost_per_km", "estimated_cost_savings", "gps_distance_traveled"
            ],
        },
        "fleet": {
            "total_fleet_size": len(vehicles),
            "active_percentage": round((active_count / n_veh) * 100.0, 1),
            "available_percentage": round((avail_count / n_veh) * 100.0, 1),
            "breakdown_count": len(breakdowns),
            "average_utilization_pct": avg_util,
        },
        "cargo": {
            "total_cargo_tons": round(delivered_tons + undelivered_tons, 2),
            "delivered_tons": round(delivered_tons, 2),
            "undelivered_tons": round(undelivered_tons, 2),
            "by_category": [{"name": k, "tons": v} for k, v in cat_totals.items()],
            "by_depot": [{"name": k, "tons": v} for k, v in depot_totals.items()],
            "by_vehicle": [
                {"name": v.registration_number, "load": round(v.current_cargo_tons, 2), "free": v.remaining_capacity_tons}
                for v in vehicles
            ],
        },
        "routes": {
            "total_distance_km": total_route_km,
            "average_route_distance_km": avg_route_km,
            "distance_saved_km": total_saved_km,
            "optimized_routes_count": len(active_routes),
            "optimization_runs_count": len(opt_runs),
            "vehicle_wise_distance": veh_dist,
        },
        "emergency": {
            "total_breakdowns": len(breakdowns),
            "active_breakdowns": sum(1 for b in breakdowns if b.status != "Recovered"),
            "avg_identification_time_min": round(sum(id_times) / len(id_times), 2) if id_times else 0.0,
            "avg_recovery_time_min": round(sum(rec_times) / len(rec_times), 2) if rec_times else 0.0,
            "successful_cargo_transfers": sum(1 for t in transfers if t.status in {"Confirmed", "Completed"}),
            "additional_distance_km": additional_bd_km,
        },
        "costs": {
            "currency": "INR",
            "is_estimated": True,
            "estimated_fuel_cost": fuel_cost,
            "estimated_driver_and_maintenance_cost": driver_maint_cost,
            "estimated_total_transport_cost": total_cost,
            "cost_per_km": cost_per_km,
            "estimated_cost_savings": est_savings,
        },
    }


def export_analytics_csv(db: Session) -> str:
    """Export fleet & route analytics report as CSV (Excel-compatible)."""
    data = compute_full_analytics(db)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Section", "Metric", "Value", "Note"])
    for k, v in data["fleet"].items():
        writer.writerow(["Fleet Analytics", k, v, "Actual DB record"])
    for k, v in data["cargo"].items():
        if not isinstance(v, list):
            writer.writerow(["Cargo Analytics", k, v, "Actual DB record"])
    for k, v in data["routes"].items():
        if not isinstance(v, list):
            writer.writerow(["Route Analytics", k, v, "Computed from optimization/routes"])
    for k, v in data["emergency"].items():
        writer.writerow(["Emergency Analytics", k, v, "Actual incident records"])
    for k, v in data["costs"].items():
        writer.writerow(["Cost Analytics", k, v, "Estimated from configured rates"])
    return buf.getvalue()
