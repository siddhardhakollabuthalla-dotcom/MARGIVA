"""Depot CRUD & inventory adjustment endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Depot, Goods, Inventory, User
from ..schemas import DepotCreate, DepotUpdate, InventoryAdjust
from ..services.fleet_service import serialize_depot

router = APIRouter(prefix="/api/depots", tags=["Depots"])


@router.get("")
def list_depots(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    depots = db.query(Depot).order_by(Depot.id.asc()).all()
    return [serialize_depot(d) for d in depots]


@router.get("/{depot_id}")
def get_depot(
    depot_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    return serialize_depot(depot)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_depot(
    payload: DepotCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator")),
):
    if db.query(Depot).filter(Depot.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Depot code already exists.")
    depot = Depot(**payload.model_dump())
    db.add(depot)
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot)


@router.put("/{depot_id}")
def update_depot(
    depot_id: int,
    payload: DepotUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(depot, k, v)
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot)


@router.delete("/{depot_id}")
def delete_depot(
    depot_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if depot.vehicles:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete depot while vehicles are assigned to it. Reassign vehicles first.",
        )
    db.delete(depot)
    db.commit()
    return {"deleted": True, "id": depot_id}


@router.post("/{depot_id}/inventory")
def adjust_depot_inventory(
    depot_id: int,
    payload: InventoryAdjust,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    goods = db.query(Goods).filter(Goods.id == payload.goods_id).first()
    if not goods:
        raise HTTPException(status_code=404, detail="Goods item not found.")

    inv = db.query(Inventory).filter(Inventory.depot_id == depot_id, Inventory.goods_id == payload.goods_id).first()
    if not inv:
        if payload.delta_tons < 0:
            raise HTTPException(status_code=400, detail="Insufficient depot stock for subtraction.")
        inv = Inventory(depot_id=depot_id, goods_id=payload.goods_id, quantity_tons=round(payload.delta_tons, 2))
        db.add(inv)
    else:
        new_qty = round(inv.quantity_tons + payload.delta_tons, 2)
        if new_qty < 0:
            raise HTTPException(status_code=400, detail="Stock cannot drop below zero.")
        inv.quantity_tons = new_qty

    db.commit()
    db.refresh(depot)
    return serialize_depot(depot)
