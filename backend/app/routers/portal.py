"""Customer bookings, vehicle recommendations, price estimation, invoices, support, maintenance & audit logs."""

from __future__ import annotations

import math
import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..config import get_settings
from ..database import get_db
from ..models import (
    AuditLog,
    Booking,
    Depot,
    Driver,
    Invoice,
    MaintenanceRecord,
    Notification,
    Payment,
    SupportTicket,
    User,
    Vehicle,
    utcnow,
)
from ..schemas import (
    BookingAssign,
    BookingCreate,
    BookingStatusUpdate,
    MaintenanceCreate,
    PaymentRecord,
    SupportTicketCreate,
    SupportTicketUpdate,
)

router = APIRouter(prefix="/api/portal", tags=["Portal & Operations"])

MANDATORY_DOC_TYPES = {"RC", "Insurance", "FC", "Permit", "PUC"}
DISPATCH_STATUSES = [
    "Pending",
    "Awaiting Vehicle",
    "Vehicle Assigned",
    "Loading",
    "Ready for Dispatch",
    "Dispatched",
    "In Transit",
    "Delivered",
    "Delayed",
    "Cancelled",
]

# Rate guide (INR/km, clearly labeled as estimated from fuel/driver/maintenance settings)
CATEGORY_SPECS = [
    {"type": "Standard truck", "max_mt": 10.0, "max_l": 6.5, "max_w": 2.3, "max_h": 2.6, "rate_factor": 1.0},
    {"type": "General freight truck", "max_mt": 18.0, "max_l": 7.5, "max_w": 2.4, "max_h": 2.8, "rate_factor": 1.15},
    {"type": "Flatbed truck", "max_mt": 24.0, "max_l": 12.0, "max_w": 2.5, "max_h": 3.0, "rate_factor": 1.3},
    {"type": "Container truck", "max_mt": 28.0, "max_l": 12.2, "max_w": 2.45, "max_h": 2.9, "rate_factor": 1.35},
    {"type": "Heavy-duty truck", "max_mt": 32.0, "max_l": 10.0, "max_w": 2.55, "max_h": 3.2, "rate_factor": 1.45},
    {"type": "High-bed trailer", "max_mt": 35.0, "max_l": 12.5, "max_w": 2.55, "max_h": 3.5, "rate_factor": 1.55},
    {"type": "Low-bed trailer", "max_mt": 50.0, "max_l": 16.0, "max_w": 3.0, "max_h": 4.2, "rate_factor": 1.85},
    {"type": "Multi-axle trailer", "max_mt": 80.0, "max_l": 20.0, "max_w": 3.5, "max_h": 4.5, "rate_factor": 2.3},
]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)) * 1.18, 2)  # 1.18 road-winding factor


def _expired_mandatory_docs(vehicle: Vehicle) -> list[str]:
    today = date.today()
    return sorted(
        {
            d.document_type
            for d in (vehicle.documents or [])
            if d.document_type in MANDATORY_DOC_TYPES and d.expiry_date and d.expiry_date < today
        }
    )


def _log_audit(db: Session, user: User, action: str, entity_type: str, entity_id: Optional[int], details: str) -> None:
    db.add(
        AuditLog(
            user_id=user.id,
            user_email=user.email,
            user_role=user.role.name if user.role else "Customer",
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
        )
    )


def _estimate_pricing(weight_tons: float, vehicle_type: Optional[str], distance_km: float) -> dict:
    s = get_settings()
    base_per_km = (s.FUEL_PRICE_PER_LITER / max(s.DEFAULT_FUEL_EFFICIENCY_KM_PER_L, 1.0)) + s.DRIVER_COST_PER_KM + s.MAINTENANCE_COST_PER_KM
    spec = next((c for c in CATEGORY_SPECS if c["type"].lower() == (vehicle_type or "").lower()), CATEGORY_SPECS[0])
    est_cost = round(distance_km * base_per_km * spec["rate_factor"], 2) if distance_km > 0 else 0.0
    handling = round(weight_tons * 120.0, 2) if distance_km > 0 else 0.0
    est_hours = round(distance_km / 42.0, 1) if distance_km > 0 else 0.0
    return {
        "estimated_distance_km": distance_km,
        "estimated_cost": est_cost,
        "additional_charges": handling,
        "total_estimate": round(est_cost + handling, 2),
        "estimated_hours": est_hours,
        "estimate_basis": "Estimated from configured per-km fuel, driver & maintenance rates (coordinates required for distance).",
    }


def _serialize_booking(b: Booking) -> dict:
    return {
        "id": b.id,
        "booking_code": b.booking_code,
        "customer_id": b.customer_id,
        "customer_name": b.customer.business_name if b.customer else None,
        "user_id": b.user_id,
        "pickup_address": b.pickup_address,
        "pickup_lat": b.pickup_lat,
        "pickup_lng": b.pickup_lng,
        "delivery_address": b.delivery_address,
        "delivery_lat": b.delivery_lat,
        "delivery_lng": b.delivery_lng,
        "cargo_description": b.cargo_description,
        "cargo_weight_tons": b.cargo_weight_tons,
        "cargo_length_m": b.cargo_length_m,
        "cargo_width_m": b.cargo_width_m,
        "cargo_height_m": b.cargo_height_m,
        "required_vehicle_type": b.required_vehicle_type,
        "preferred_pickup_date": b.preferred_pickup_date.isoformat() if b.preferred_pickup_date else None,
        "additional_requirements": b.additional_requirements,
        "estimated_distance_km": b.estimated_distance_km,
        "estimated_cost": b.estimated_cost,
        "additional_charges": b.additional_charges,
        "estimated_hours": b.estimated_hours,
        "status": b.status,
        "assigned_depot_id": b.assigned_depot_id,
        "depot_name": b.depot.name if b.depot else None,
        "assigned_vehicle_id": b.assigned_vehicle_id,
        "vehicle_registration": b.vehicle.registration_number if b.vehicle else None,
        "vehicle_type": b.vehicle.vehicle_type if b.vehicle else None,
        "vehicle_lat": b.vehicle.latitude if b.vehicle else None,
        "vehicle_lng": b.vehicle.longitude if b.vehicle else None,
        "assigned_driver_id": b.assigned_driver_id,
        "driver_name": b.driver.full_name if b.driver else None,
        "notes": b.notes,
        "has_attachment": bool(b.attachment_name),
        "attachment_name": b.attachment_name,
        "created_at": b.created_at.isoformat() if b.created_at else None,
        "updated_at": b.updated_at.isoformat() if b.updated_at else None,
    }


@router.get("/recommend-vehicles")
def recommend_vehicles(
    weight_tons: float = Query(gt=0),
    length_m: Optional[float] = Query(default=None),
    width_m: Optional[float] = Query(default=None),
    height_m: Optional[float] = Query(default=None),
    pickup_lat: Optional[float] = Query(default=None),
    pickup_lng: Optional[float] = Query(default=None),
    delivery_lat: Optional[float] = Query(default=None),
    delivery_lng: Optional[float] = Query(default=None),
    _: User = Depends(get_current_user),
):
    dist = 0.0
    if None not in (pickup_lat, pickup_lng, delivery_lat, delivery_lng):
        dist = _haversine_km(pickup_lat, pickup_lng, delivery_lat, delivery_lng)

    recs = []
    for spec in CATEGORY_SPECS:
        reasons = []
        suitable = True
        if weight_tons > spec["max_mt"]:
            suitable = False
            reasons.append(f"Exceeds max capacity ({spec['max_mt']} MT < {weight_tons} MT)")
        if length_m and length_m > spec["max_l"]:
            suitable = False
            reasons.append(f"Cargo length {length_m}m > {spec['max_l']}m")
        if width_m and width_m > spec["max_w"]:
            suitable = False
            reasons.append(f"Cargo width {width_m}m > {spec['max_w']}m")
        if height_m and height_m > spec["max_h"]:
            suitable = False
            reasons.append(f"Cargo height {height_m}m > {spec['max_h']}m")
        if suitable:
            spare = round(spec["max_mt"] - weight_tons, 1)
            reasons.append(f"Fits {weight_tons} MT with {spare} MT headroom")
        pricing = _estimate_pricing(weight_tons, spec["type"], dist)
        recs.append({
            "vehicle_type": spec["type"],
            "max_capacity_tons": spec["max_mt"],
            "max_dimensions_m": f"{spec['max_l']}×{spec['max_w']}×{spec['max_h']}",
            "suitable": suitable,
            "reason": "; ".join(reasons),
            **pricing,
        })
    return {"distance_km": dist, "distance_calculated": dist > 0, "recommendations": recs}


@router.get("/customer/summary")
def customer_summary(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    bookings = db.query(Booking).filter(Booking.user_id == current_user.id).order_by(Booking.created_at.desc()).all()
    invoices = (
        db.query(Invoice).filter(Invoice.customer_id == current_user.customer_id).all()
        if current_user.customer_id
        else []
    )
    pending_amt = round(sum(i.total_amount for i in invoices if i.status == "Pending"), 2)
    return {
        "total_bookings": len(bookings),
        "active_shipments": sum(1 for b in bookings if b.status not in {"Delivered", "Cancelled"}),
        "completed_deliveries": sum(1 for b in bookings if b.status == "Delivered"),
        "pending_payments": pending_amt,
        "pending_invoices_count": sum(1 for i in invoices if i.status == "Pending"),
        "recent_bookings": [_serialize_booking(b) for b in bookings[:6]],
    }


@router.get("/bookings")
def list_bookings(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    depot_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else "Customer"
    q = db.query(Booking)
    if role_name == "Customer":
        q = q.filter(Booking.user_id == current_user.id)
    elif role_name == "Driver":
        if not current_user.driver_profile:
            return []
        q = q.filter(Booking.assigned_driver_id == current_user.driver_profile.id)
    elif role_name == "Depot Manager":
        from .depots import _assigned_depot_ids
        allowed = _assigned_depot_ids(db, current_user)
        if depot_id and depot_id not in allowed:
            raise HTTPException(status_code=403, detail="Not authorized for this depot.")
        if allowed:
            q = q.filter((Booking.assigned_depot_id.in_(allowed)) | (Booking.assigned_depot_id.is_(None)))
        else:
            q = q.filter(Booking.assigned_depot_id.is_(None))
    if depot_id:
        q = q.filter(Booking.assigned_depot_id == depot_id)
    if status_filter:
        q = q.filter(Booking.status == status_filter)
    return [_serialize_booking(b) for b in q.order_by(Booking.created_at.desc()).all()]


@router.post("/bookings", status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: BookingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Prevent obviously unsuitable vehicle category selection vs weight
    if payload.required_vehicle_type:
        spec = next((c for c in CATEGORY_SPECS if c["type"].lower() == payload.required_vehicle_type.lower()), None)
        if spec and payload.cargo_weight_tons > spec["max_mt"]:
            raise HTTPException(
                status_code=400,
                detail=f"{spec['type']} supports up to {spec['max_mt']} MT, cannot carry {payload.cargo_weight_tons} MT.",
            )

    dist = 0.0
    if None not in (payload.pickup_lat, payload.pickup_lng, payload.delivery_lat, payload.delivery_lng):
        dist = _haversine_km(payload.pickup_lat, payload.pickup_lng, payload.delivery_lat, payload.delivery_lng)
    pricing = _estimate_pricing(payload.cargo_weight_tons, payload.required_vehicle_type, dist)

    b = Booking(
        booking_code=f"BKG-{uuid.uuid4().hex[:6].upper()}",
        customer_id=current_user.customer_id,
        user_id=current_user.id,
        pickup_address=payload.pickup_address.strip(),
        pickup_lat=payload.pickup_lat,
        pickup_lng=payload.pickup_lng,
        delivery_address=payload.delivery_address.strip(),
        delivery_lat=payload.delivery_lat,
        delivery_lng=payload.delivery_lng,
        cargo_description=payload.cargo_description.strip(),
        cargo_weight_tons=payload.cargo_weight_tons,
        cargo_length_m=payload.cargo_length_m,
        cargo_width_m=payload.cargo_width_m,
        cargo_height_m=payload.cargo_height_m,
        required_vehicle_type=payload.required_vehicle_type,
        preferred_pickup_date=payload.preferred_pickup_date,
        additional_requirements=payload.additional_requirements,
        estimated_distance_km=pricing["estimated_distance_km"],
        estimated_cost=pricing["estimated_cost"],
        additional_charges=pricing["additional_charges"],
        estimated_hours=pricing["estimated_hours"],
        status="Pending",
    )
    db.add(b)
    db.flush()

    if pricing["total_estimate"] > 0:
        subtotal = pricing["total_estimate"]
        tax = round(subtotal * 0.18, 2)
        db.add(
            Invoice(
                invoice_code=f"INV-{uuid.uuid4().hex[:6].upper()}",
                booking_id=b.id,
                customer_id=current_user.customer_id,
                subtotal=subtotal,
                tax_amount=tax,
                total_amount=round(subtotal + tax, 2),
                status="Pending",
            )
        )

    for role in ("Administrator", "Logistics Manager"):
        db.add(
            Notification(
                target_role=role,
                notif_type="info",
                title=f"New booking: {b.booking_code} ({b.cargo_weight_tons} MT)",
                message=f"{current_user.full_name}: {b.pickup_address} → {b.delivery_address}.",
                entity_type="booking",
                entity_id=b.id,
                action_page="dispatch",
            )
        )
    _log_audit(db, current_user, "CREATE_BOOKING", "booking", b.id, f"{b.booking_code}: {b.cargo_weight_tons} MT")
    db.commit()
    db.refresh(b)
    return _serialize_booking(b)


@router.post("/bookings/{booking_id}/attachment")
async def upload_booking_attachment(
    booking_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    b = db.query(Booking).filter(Booking.id == booking_id).first()
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")
    role_name = current_user.role.name if current_user.role else "Customer"
    if role_name == "Customer" and b.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")
    ct = (file.content_type or "").lower()
    if ct not in {"application/pdf", "image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=400, detail="Only PDF, JPG, PNG, and WEBP files are allowed.")
    raw = await file.read()
    if not raw or len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File must be non-empty and at most 5 MB.")
    b.attachment_name = (file.filename or "attachment")[:200]
    b.attachment_type = ct
    b.attachment_bytes = raw
    db.commit()
    return {"uploaded": True, "attachment_name": b.attachment_name}


@router.get("/bookings/{booking_id}/attachment")
def get_booking_attachment(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    b = db.query(Booking).filter(Booking.id == booking_id).first()
    if not b or not b.attachment_bytes:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    role_name = current_user.role.name if current_user.role else "Customer"
    if role_name == "Customer" and b.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")
    return Response(
        content=bytes(b.attachment_bytes),
        media_type=b.attachment_type or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{b.attachment_name}"', "Cache-Control": "private, no-store"},
    )


@router.put("/bookings/{booking_id}/assign")
def assign_booking_vehicle(
    booking_id: int,
    payload: BookingAssign,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    b = db.query(Booking).filter(Booking.id == booking_id).first()
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")
    depot = db.query(Depot).filter(Depot.id == payload.depot_id).first()
    if not depot or (depot.approval_status or "Approved") != "Approved":
        raise HTTPException(status_code=400, detail="Only APPROVED depots can be assigned.")
    veh = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id).first()
    if not veh:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if veh.status in {"Under Maintenance", "Breakdown", "Pending Verification"}:
        raise HTTPException(status_code=400, detail=f"Vehicle {veh.registration_number} is '{veh.status}' and cannot be allocated.")
    if (veh.verification_status or "Pending") != "Verified":
        raise HTTPException(status_code=400, detail=f"Vehicle {veh.registration_number} is not Verified yet.")
    expired = _expired_mandatory_docs(veh)
    if expired:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot dispatch {veh.registration_number}: expired mandatory document(s): {', '.join(expired)}.",
        )
    if veh.remaining_capacity_tons + 1e-6 < b.cargo_weight_tons:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient capacity on {veh.registration_number}: {veh.remaining_capacity_tons} MT free < {b.cargo_weight_tons} MT required.",
        )

    b.assigned_depot_id = depot.id
    b.assigned_vehicle_id = veh.id
    b.assigned_driver_id = payload.driver_id or veh.assigned_driver_id
    b.status = "Vehicle Assigned"
    if payload.notes:
        b.notes = payload.notes

    if b.user_id:
        db.add(
            Notification(
                user_id=b.user_id,
                target_role="Customer",
                notif_type="success",
                title=f"Vehicle assigned: {b.booking_code}",
                message=f"{veh.registration_number} ({veh.vehicle_type}) assigned from {depot.name}.",
                entity_type="booking",
                entity_id=b.id,
                action_page="customer-portal",
            )
        )
    _log_audit(db, current_user, "ASSIGN_BOOKING", "booking", b.id, f"{b.booking_code} → {veh.registration_number}")
    db.commit()
    db.refresh(b)
    return _serialize_booking(b)


@router.put("/bookings/{booking_id}/status")
def update_booking_status(
    booking_id: int,
    payload: BookingStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    if payload.status not in DISPATCH_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {', '.join(DISPATCH_STATUSES)}")
    b = db.query(Booking).filter(Booking.id == booking_id).first()
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found.")
    prev = b.status
    b.status = payload.status
    if payload.notes:
        b.notes = payload.notes
    if b.user_id:
        db.add(
            Notification(
                user_id=b.user_id,
                target_role="Customer",
                notif_type="info" if payload.status != "Delayed" else "warning",
                title=f"Shipment {payload.status}: {b.booking_code}",
                message=f"Status updated from {prev} to {payload.status}.",
                entity_type="booking",
                entity_id=b.id,
                action_page="customer-portal",
            )
        )
    _log_audit(db, current_user, "UPDATE_BOOKING_STATUS", "booking", b.id, f"{prev} → {payload.status}")
    db.commit()
    db.refresh(b)
    return _serialize_booking(b)


@router.get("/invoices")
def list_invoices(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    role_name = current_user.role.name if current_user.role else "Customer"
    q = db.query(Invoice)
    if role_name == "Customer":
        if not current_user.customer_id:
            return []
        q = q.filter(Invoice.customer_id == current_user.customer_id)
    elif role_name == "Driver":
        return []
    rows = q.order_by(Invoice.issued_at.desc()).all()
    return [
        {
            "id": i.id,
            "invoice_code": i.invoice_code,
            "booking_id": i.booking_id,
            "booking_code": i.booking.booking_code if i.booking else None,
            "subtotal": i.subtotal,
            "tax_amount": i.tax_amount,
            "total_amount": i.total_amount,
            "status": i.status,
            "issued_at": i.issued_at.isoformat() if i.issued_at else None,
            "paid_at": i.paid_at.isoformat() if i.paid_at else None,
            "payments": [
                {"id": p.id, "amount": p.amount, "method": p.method, "reference": p.reference, "recorded_at": p.recorded_at.isoformat()}
                for p in (i.payments or [])
            ],
        }
        for i in rows
    ]


@router.post("/invoices/{invoice_id}/record-payment")
def record_payment(
    invoice_id: int,
    payload: PaymentRecord,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    pay = Payment(
        invoice_id=inv.id,
        customer_id=inv.customer_id,
        amount=payload.amount,
        method=payload.method,
        reference=payload.reference,
        status="Recorded",
    )
    db.add(pay)
    db.flush()
    paid_total = sum(p.amount for p in inv.payments)
    if paid_total + 0.01 >= inv.total_amount:
        inv.status = "Paid"
        inv.paid_at = utcnow()
    _log_audit(db, current_user, "RECORD_PAYMENT", "invoice", inv.id, f"INR {payload.amount} ({payload.method})")
    db.commit()
    return {"invoice_id": inv.id, "status": inv.status, "paid_total": round(paid_total, 2)}


@router.get("/support")
def list_support_tickets(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    role_name = current_user.role.name if current_user.role else "Customer"
    q = db.query(SupportTicket)
    if role_name not in {"Administrator", "Logistics Manager"}:
        q = q.filter(SupportTicket.user_id == current_user.id)
    rows = q.order_by(SupportTicket.created_at.desc()).all()
    return [
        {
            "id": t.id,
            "ticket_code": t.ticket_code,
            "booking_id": t.booking_id,
            "category": t.category,
            "subject": t.subject,
            "message": t.message,
            "status": t.status,
            "response_notes": t.response_notes,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in rows
    ]


@router.post("/support", status_code=status.HTTP_201_CREATED)
def create_support_ticket(
    payload: SupportTicketCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    t = SupportTicket(
        ticket_code=f"TKT-{uuid.uuid4().hex[:6].upper()}",
        user_id=current_user.id,
        customer_id=current_user.customer_id,
        booking_id=payload.booking_id,
        category=payload.category,
        subject=payload.subject.strip(),
        message=payload.message.strip(),
        status="Open",
    )
    db.add(t)
    db.flush()
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="info",
            title=f"Support ticket: {t.ticket_code}",
            message=f"{current_user.full_name}: {t.subject}",
            entity_type="support_ticket",
            entity_id=t.id,
            action_page="admin",
        )
    )
    db.commit()
    db.refresh(t)
    return {"id": t.id, "ticket_code": t.ticket_code, "status": t.status}


@router.put("/support/{ticket_id}")
def update_support_ticket(
    ticket_id: int,
    payload: SupportTicketUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    t = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    t.status = payload.status
    t.response_notes = payload.response_notes
    _log_audit(db, current_user, "UPDATE_TICKET", "support_ticket", t.id, f"Status → {payload.status}")
    db.commit()
    return {"id": t.id, "status": t.status}


@router.get("/maintenance")
def list_maintenance(
    vehicle_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    q = db.query(MaintenanceRecord)
    if vehicle_id:
        q = q.filter(MaintenanceRecord.vehicle_id == vehicle_id)
    rows = q.order_by(MaintenanceRecord.service_date.desc()).all()
    return [
        {
            "id": m.id,
            "vehicle_id": m.vehicle_id,
            "vehicle_registration": m.vehicle.registration_number if m.vehicle else None,
            "service_type": m.service_type,
            "service_date": m.service_date.isoformat(),
            "next_service_date": m.next_service_date.isoformat() if m.next_service_date else None,
            "expense": m.expense,
            "downtime_hours": m.downtime_hours,
            "notes": m.notes,
        }
        for m in rows
    ]


@router.post("/maintenance", status_code=status.HTTP_201_CREATED)
def create_maintenance(
    payload: MaintenanceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    v = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    m = MaintenanceRecord(
        vehicle_id=v.id,
        service_type=payload.service_type,
        service_date=payload.service_date,
        next_service_date=payload.next_service_date,
        expense=payload.expense,
        downtime_hours=payload.downtime_hours,
        notes=payload.notes,
        recorded_by_user_id=current_user.id,
    )
    v.last_maintenance_date = payload.service_date
    if payload.next_service_date:
        v.next_service_date = payload.next_service_date
    if payload.mark_under_maintenance:
        v.status = "Under Maintenance"
    db.add(m)
    _log_audit(db, current_user, "LOG_MAINTENANCE", "vehicle", v.id, f"{v.registration_number}: {payload.service_type} (INR {payload.expense})")
    db.commit()
    db.refresh(m)
    return {"id": m.id, "vehicle_id": v.id, "vehicle_status": v.status}


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = Query(default=100, le=300),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": a.id,
            "user_email": a.user_email,
            "user_role": a.user_role,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "details": a.details,
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a in rows
    ]
