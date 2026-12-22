"""Driver management endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Driver, User
from ..schemas import DriverCreate, DriverUpdate

router = APIRouter(prefix="/api/drivers", tags=["Drivers"])


def _serialize_driver(d: Driver) -> dict:
    veh = d.assigned_vehicles[0] if d.assigned_vehicles else None
    return {
        "id": d.id,
        "code": d.code,
        "full_name": d.full_name,
        "phone": d.phone,
        "license_number": d.license_number,
        "experience_years": d.experience_years,
        "status": d.status,
        "assigned_vehicle_id": veh.id if veh else None,
        "assigned_vehicle_reg": veh.registration_number if veh else None,
        "assigned_vehicle_status": veh.status if veh else None,
    }


@router.get("")
def list_drivers(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    return [_serialize_driver(d) for d in db.query(Driver).order_by(Driver.id.asc()).all()]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_driver(
    payload: DriverCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    if db.query(Driver).filter(Driver.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Driver code already exists.")
    if db.query(Driver).filter(Driver.license_number == payload.license_number).first():
        raise HTTPException(status_code=400, detail="License number already registered.")
    d = Driver(**payload.model_dump())
    db.add(d)
    db.commit()
    db.refresh(d)
    return _serialize_driver(d)


@router.put("/{driver_id}")
def update_driver(
    driver_id: int,
    payload: DriverUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    d = db.query(Driver).filter(Driver.id == driver_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Driver not found.")
    for k, val in payload.model_dump(exclude_unset=True).items():
        setattr(d, k, val)
    db.commit()
    db.refresh(d)
    return _serialize_driver(d)
