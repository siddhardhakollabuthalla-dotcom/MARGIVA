"""Notifications endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Notification, User

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


@router.get("")
def list_notifications(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    role_name = current_user.role.name if current_user.role else "Customer"
    q = db.query(Notification)
    if role_name != "Administrator":
        q = q.filter(
            (Notification.user_id == current_user.id)
            | ((Notification.user_id.is_(None)) & ((Notification.target_role.is_(None)) | (Notification.target_role == role_name)))
        )
    rows = q.order_by(Notification.created_at.desc()).limit(40).all()
    return [
        {
            "id": n.id,
            "notif_type": n.notif_type,
            "title": n.title,
            "message": n.message,
            "entity_type": n.entity_type,
            "entity_id": n.entity_id,
            "action_page": n.action_page,
            "related_vehicle_id": n.related_vehicle_id,
            "target_role": n.target_role,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat(),
        }
        for n in rows
    ]


@router.put("/{notif_id}/read")
def mark_read(notif_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.id == notif_id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"id": notif_id, "is_read": True}


@router.post("/read-all")
def mark_all_read(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    db.query(Notification).filter(Notification.is_read.is_(False)).update({"is_read": True})
    db.commit()
    return {"ok": True}
