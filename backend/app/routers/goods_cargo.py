"""Goods catalog, cargo inventory & transfer audit history endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Cargo, CargoTransfer, Customer, Depot, Goods, User, Vehicle
from ..schemas import CargoCreate, GoodsCreate
from ..services.fleet_service import assign_cargo_to_vehicle_tx, serialize_cargo

router = APIRouter(prefix="/api/cargo", tags=["Cargo & Goods"])


@router.get("/goods")
def list_goods(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    goods = db.query(Goods).order_by(Goods.id.asc()).all()
    return [
        {
            "id": g.id,
            "code": g.code,
            "name": g.name,
            "category": g.category,
            "unit": g.unit,
            "unit_weight_tons": g.unit_weight_tons,
            "unit_volume_m3": g.unit_volume_m3,
            "requires_special_handling": g.requires_special_handling,
            "compatible_vehicle_types": g.compatible_vehicle_types or [],
            "description": g.description,
        }
        for g in goods
    ]


@router.post("/goods", status_code=status.HTTP_201_CREATED)
def create_goods(
    payload: GoodsCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    if db.query(Goods).filter(Goods.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Goods code already exists.")
    g = Goods(**payload.model_dump())
    db.add(g)
    db.commit()
    db.refresh(g)
    return {"id": g.id, "code": g.code, "name": g.name, "category": g.category}


@router.get("")
def list_cargo(
    vehicle_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    q = db.query(Cargo)
    if vehicle_id is not None:
        q = q.filter(Cargo.assigned_vehicle_id == vehicle_id)
    if status_filter:
        q = q.filter(Cargo.delivery_status == status_filter)
    return [serialize_cargo(c) for c in q.order_by(Cargo.id.desc()).all()]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_cargo(
    payload: CargoCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    goods = db.query(Goods).filter(Goods.id == payload.goods_id).first()
    if not goods:
        raise HTTPException(status_code=404, detail="Goods not found.")
    depot = db.query(Depot).filter(Depot.id == payload.loading_depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Loading depot not found.")
    customer = db.query(Customer).filter(Customer.id == payload.destination_customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Destination customer not found.")
    vehicle = None
    if payload.assigned_vehicle_id is not None:
        vehicle = db.query(Vehicle).filter(Vehicle.id == payload.assigned_vehicle_id).first()
        if not vehicle:
            raise HTTPException(status_code=404, detail="Assigned vehicle not found.")

    cargo = assign_cargo_to_vehicle_tx(
        db=db,
        goods=goods,
        depot=depot,
        customer=customer,
        quantity=payload.quantity,
        weight_tons=payload.weight_tons,
        volume_m3=payload.volume_m3,
        vehicle=vehicle,
        order_id=payload.order_id,
    )
    db.commit()
    db.refresh(cargo)
    return serialize_cargo(cargo)


@router.get("/transfers")
def list_cargo_transfers(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    xfers = db.query(CargoTransfer).order_by(CargoTransfer.proposed_at.desc()).limit(100).all()
    return [
        {
            "id": x.id,
            "transfer_code": x.transfer_code,
            "breakdown_id": x.breakdown_id,
            "cargo_id": x.cargo_id,
            "goods_name": x.cargo.goods_name if x.cargo else None,
            "from_vehicle_id": x.from_vehicle_id,
            "from_registration": x.from_vehicle.registration_number if x.from_vehicle else None,
            "to_vehicle_id": x.to_vehicle_id,
            "to_registration": x.to_vehicle.registration_number if x.to_vehicle else None,
            "destination_customer_name": x.destination_customer.business_name if x.destination_customer else None,
            "transferred_weight_tons": round(x.transferred_weight_tons, 2),
            "status": x.status,
            "notes": x.notes,
            "confirmed_at": x.confirmed_at.isoformat() if x.confirmed_at else None,
        }
        for x in xfers
    ]
