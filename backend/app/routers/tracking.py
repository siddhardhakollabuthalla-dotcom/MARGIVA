"""Live GPS tracking, route geometry & historical location endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload, selectinload

from ..auth import get_current_user, require_permission
from ..database import get_db
from ..models import Cargo, Customer, Depot, Route, RouteStop, User, Vehicle, VehicleLocation
from ..schemas import LocationUpdate
from ..services.fleet_service import serialize_vehicle
from ..ws_manager import ws_manager

router = APIRouter(prefix="/api/tracking", tags=["Tracking"])


@router.get("/vehicles")
def get_live_fleet(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    vehicles = (
        db.query(Vehicle)
        .options(
            joinedload(Vehicle.driver),
            joinedload(Vehicle.depot),
            selectinload(Vehicle.documents),
            selectinload(Vehicle.cargo_items).joinedload(Cargo.loading_depot),
            selectinload(Vehicle.cargo_items).joinedload(Cargo.destination_customer),
        )
        .order_by(Vehicle.id.asc())
        .all()
    )
    depots = db.query(Depot).options(selectinload(Depot.vehicles)).order_by(Depot.id.asc()).all()
    customers = db.query(Customer).order_by(Customer.id.asc()).all()
    active_routes = (
        db.query(Route)
        .options(
            joinedload(Route.vehicle),
            selectinload(Route.stops).joinedload(RouteStop.customer),
            selectinload(Route.stops).joinedload(RouteStop.depot),
        )
        .filter(Route.is_active.is_(True))
        .all()
    )

    return {
        "gps_mode": "simulated",
        "vehicles": [serialize_vehicle(v, include_cargo=True) for v in vehicles],
        "depots": [
            {
                "id": d.id,
                "code": d.code,
                "name": d.name,
                "address": d.address,
                "latitude": d.latitude,
                "longitude": d.longitude,
                "operating_status": d.operating_status,
                "assigned_trucks_count": len(d.vehicles),
            }
            for d in depots
        ],
        "customers": [
            {
                "id": c.id,
                "code": c.code,
                "business_name": c.business_name,
                "address": c.address,
                "latitude": c.latitude,
                "longitude": c.longitude,
                "priority": c.priority,
            }
            for c in customers
        ],
        "routes": [
            {
                "id": r.id,
                "route_code": r.route_code,
                "vehicle_id": r.vehicle_id,
                "registration_number": r.vehicle.registration_number if r.vehicle else None,
                "depot_id": r.depot_id,
                "status": r.status,
                "total_distance_km": round(r.total_distance_km, 2),
                "estimated_duration_min": round(r.estimated_duration_min, 1),
                "total_load_tons": round(r.total_load_tons, 2),
                "polyline": r.polyline_json or [],
                "progress_pct": round((r.current_waypoint_idx / max(len(r.polyline_json or []) - 1, 1)) * 100.0, 1),
                "stops": [
                    {
                        "stop_sequence": s.stop_sequence,
                        "stop_type": s.stop_type,
                        "latitude": s.latitude,
                        "longitude": s.longitude,
                        "label": s.customer.business_name if s.customer else (s.depot.name if s.depot else "Transfer Site"),
                        "planned_load_tons": round(s.planned_load_tons, 2),
                        "eta_minutes": round(s.eta_minutes, 1),
                        "status": s.status,
                    }
                    for s in r.stops
                ],
            }
            for r in active_routes
        ],
    }


@router.post("/location")
async def update_vehicle_location(
    payload: LocationUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("share_gps")),
):
    veh = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id).first()
    if not veh:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if veh.status == "Breakdown":
        raise HTTPException(status_code=400, detail="Broken-down vehicle movement is locked until recovery.")

    veh.latitude = payload.latitude
    veh.longitude = payload.longitude
    veh.speed_kmh = payload.speed_kmh
    veh.is_gps_simulated = payload.source == "simulated"

    db.add(
        VehicleLocation(
            vehicle_id=veh.id,
            latitude=payload.latitude,
            longitude=payload.longitude,
            speed_kmh=payload.speed_kmh,
            heading_deg=payload.heading_deg,
            source=payload.source,
        )
    )
    db.commit()

    telemetry = {
        "vehicle_id": veh.id,
        "registration_number": veh.registration_number,
        "latitude": round(veh.latitude, 6),
        "longitude": round(veh.longitude, 6),
        "speed_kmh": veh.speed_kmh,
        "heading_deg": payload.heading_deg,
        "status": veh.status,
        "source": payload.source,
    }
    await ws_manager.broadcast("location_update", {"vehicles": [telemetry], "simulated": veh.is_gps_simulated})
    return telemetry


@router.get("/vehicles/{vehicle_id}/history")
def get_location_history(
    vehicle_id: int,
    limit: int = 50,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    rows = (
        db.query(VehicleLocation)
        .filter(VehicleLocation.vehicle_id == vehicle_id)
        .order_by(VehicleLocation.recorded_at.desc())
        .limit(min(limit, 200))
        .all()
    )
    return [
        {
            "id": r.id,
            "latitude": r.latitude,
            "longitude": r.longitude,
            "speed_kmh": r.speed_kmh,
            "heading_deg": r.heading_deg,
            "source": r.source,
            "recorded_at": r.recorded_at.isoformat(),
        }
        for r in rows
    ]
