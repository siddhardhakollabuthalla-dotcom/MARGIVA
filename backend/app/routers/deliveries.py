"""Delivery lifecycle management & driver status update endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_permission
from ..database import get_db
from ..models import Delivery, User
from ..schemas import DeliveryStatusUpdate
from ..services.fleet_service import serialize_delivery, update_delivery_status_tx
from ..ws_manager import ws_manager

router = APIRouter(prefix="/api/deliveries", tags=["Deliveries"])


@router.get("")
def list_deliveries(
    status_filter: Optional[str] = None,
    vehicle_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Delivery).options(
        joinedload(Delivery.cargo),
        joinedload(Delivery.customer),
        joinedload(Delivery.depot),
        joinedload(Delivery.vehicle),
    )
    role_name = current_user.role.name if current_user.role else "Customer"
    if status_filter:
        q = q.filter(Delivery.status == status_filter)
    if role_name == "Customer":
        if not current_user.customer_id:
            return []
        q = q.filter(Delivery.customer_id == current_user.customer_id)
    elif vehicle_id is not None:
        q = q.filter(Delivery.vehicle_id == vehicle_id)
    elif role_name == "Driver":
        if not current_user.driver_profile:
            return []
        veh_ids = [v.id for v in current_user.driver_profile.assigned_vehicles]
        if not veh_ids:
            return []
        q = q.filter(Delivery.vehicle_id.in_(veh_ids))
    deliveries = q.order_by(Delivery.updated_at.desc()).all()
    return [serialize_delivery(d) for d in deliveries]


@router.get("/{delivery_id}/history")
def get_delivery_history(
    delivery_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    d = db.query(Delivery).filter(Delivery.id == delivery_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Delivery not found.")
    return [
        {
            "id": h.id,
            "previous_status": h.previous_status,
            "new_status": h.new_status,
            "vehicle_id": h.vehicle_id,
            "notes": h.notes,
            "recorded_at": h.recorded_at.isoformat(),
        }
        for h in sorted(d.history, key=lambda x: x.recorded_at, reverse=True)
    ]


@router.put("/{delivery_id}/status")
async def update_delivery_status(
    delivery_id: int,
    payload: DeliveryStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("update_delivery_status")),
):
    delivery = db.query(Delivery).filter(Delivery.id == delivery_id).first()
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery not found.")
    updated = update_delivery_status_tx(
        db=db,
        delivery=delivery,
        new_status=payload.status,
        user_id=current_user.id,
        delivered_tons=payload.delivered_tons,
        customer_confirmed=payload.customer_confirmed,
        notes=payload.notes,
        delay_reason=payload.delay_reason,
    )
    db.commit()
    db.refresh(updated)
    out = serialize_delivery(updated)
    await ws_manager.broadcast("delivery_update", out)
    return out
