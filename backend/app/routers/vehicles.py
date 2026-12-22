"""Vehicle management & per-vehicle cargo inventory endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload, selectinload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Cargo, Depot, Driver, User, Vehicle
from ..schemas import VehicleCreate, VehicleUpdate
from ..services.fleet_service import serialize_cargo, serialize_vehicle, UNDELIVERED_CARGO_STATUSES

router = APIRouter(prefix="/api/vehicles", tags=["Vehicles"])


@router.get("")
def list_vehicles(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    depot_id: Optional[int] = None,
    include_cargo: bool = False,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    q = db.query(Vehicle).options(
        joinedload(Vehicle.driver),
        joinedload(Vehicle.depot),
        selectinload(Vehicle.documents),
    )
    if include_cargo:
        q = q.options(
            selectinload(Vehicle.cargo_items).joinedload(Cargo.loading_depot),
            selectinload(Vehicle.cargo_items).joinedload(Cargo.destination_customer),
        )
    if status_filter:
        q = q.filter(Vehicle.status == status_filter)
    if depot_id is not None:
        q = q.filter(Vehicle.assigned_depot_id == depot_id)
    vehicles = q.order_by(Vehicle.id.asc()).all()
    return [serialize_vehicle(v, include_cargo=include_cargo) for v in vehicles]


@router.get("/{vehicle_id}")
def get_vehicle(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    return serialize_vehicle(v, include_cargo=True)


@router.get("/{vehicle_id}/cargo")
def get_vehicle_cargo(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    active_cargo = [c for c in v.cargo_items if c.delivery_status in UNDELIVERED_CARGO_STATUSES]
    return {
        "vehicle_id": v.id,
        "registration_number": v.registration_number,
        "vehicle_type": v.vehicle_type,
        "max_capacity_tons": round(v.max_capacity_tons, 2),
        "total_cargo_tons": round(sum(c.weight_tons for c in active_cargo), 2),
        "remaining_capacity_tons": v.remaining_capacity_tons,
        "items": [serialize_cargo(c) for c in active_cargo],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_vehicle(
    payload: VehicleCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    if db.query(Vehicle).filter(Vehicle.registration_number == payload.registration_number).first():
        raise HTTPException(status_code=400, detail="Registration number already exists.")
    if payload.assigned_depot_id and not db.query(Depot).filter(Depot.id == payload.assigned_depot_id).first():
        raise HTTPException(status_code=404, detail="Assigned depot not found.")
    if payload.assigned_driver_id and not db.query(Driver).filter(Driver.id == payload.assigned_driver_id).first():
        raise HTTPException(status_code=404, detail="Assigned driver not found.")
    data = payload.model_dump()
    if not data.get("verification_status"):
        data["verification_status"] = "Verified"
    v = Vehicle(**data)
    db.add(v)
    db.commit()
    db.refresh(v)
    return serialize_vehicle(v, include_cargo=True)


@router.put("/{vehicle_id}")
def update_vehicle(
    vehicle_id: int,
    payload: VehicleUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    updates = payload.model_dump(exclude_unset=True)
    if "max_capacity_tons" in updates and updates["max_capacity_tons"] < v.current_cargo_tons - 1e-6:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot reduce max capacity below current cargo weight ({v.current_cargo_tons:.2f}t).",
        )
    for k, val in updates.items():
        setattr(v, k, val)
    db.commit()
    db.refresh(v)
    return serialize_vehicle(v, include_cargo=True)


@router.delete("/{vehicle_id}")
def delete_vehicle(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator")),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if v.current_cargo_tons > 0.01:
        raise HTTPException(status_code=400, detail="Cannot delete a vehicle currently carrying cargo.")
    db.delete(v)
    db.commit()
    return {"deleted": True, "id": vehicle_id}
