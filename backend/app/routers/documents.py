"""Secure vehicle document upload, preview, expiry checks & driver vehicle self-management."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Driver, Notification, User, Vehicle, VehicleDocument, utcnow
from ..schemas import DriverVehicleRegistration
from ..services.fleet_service import serialize_vehicle

router = APIRouter(prefix="/api/documents", tags=["Vehicle Documents"])

ALLOWED_DOC_TYPES = {
    "RC",
    "Insurance",
    "FC",
    "Permit",
    "PUC",
    "Driving Licence",
    "Other",
}

ALLOWED_CONTENT_TYPES = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}

MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB per document


def _expiry_state(exp: Optional[date]) -> str:
    if not exp:
        return "no_expiry"
    days = (exp - date.today()).days
    if days < 0:
        return "expired"
    if days <= 30:
        return "expiring_soon"
    return "valid"


def _days_until_expiry(exp: Optional[date]) -> Optional[int]:
    if not exp:
        return None
    return (exp - date.today()).days


def serialize_document(doc: VehicleDocument) -> dict:
    return {
        "id": doc.id,
        "vehicle_id": doc.vehicle_id,
        "vehicle_registration": doc.vehicle.registration_number if doc.vehicle else None,
        "driver_id": doc.driver_id,
        "driver_name": doc.driver.full_name if doc.driver else None,
        "document_type": doc.document_type,
        "file_name": doc.file_name,
        "content_type": doc.content_type,
        "file_size_bytes": doc.file_size_bytes,
        "expiry_date": doc.expiry_date.isoformat() if doc.expiry_date else None,
        "expiry_status": _expiry_state(doc.expiry_date),
        "days_until_expiry": _days_until_expiry(doc.expiry_date),
        "verification_status": doc.verification_status or "Pending",
        "verification_notes": doc.verification_notes,
        "verified_at": doc.verified_at.isoformat() if doc.verified_at else None,
        "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
        "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
    }


def _validate_file_magic(raw: bytes, content_type: str) -> bool:
    if content_type == "application/pdf":
        return raw.startswith(b"%PDF-")
    if content_type == "image/jpeg":
        return raw.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return raw.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/webp":
        return raw.startswith(b"RIFF") and raw[8:12] == b"WEBP"
    return False


def _ensure_can_access_vehicle(user: User, vehicle: Vehicle) -> None:
    role_name = user.role.name if user.role else "Customer"
    if role_name in {"Administrator", "Logistics Manager", "Depot Manager"}:
        return
    if role_name == "Driver" and user.driver_profile and vehicle.assigned_driver_id == user.driver_profile.id:
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this vehicle's documents.")


@router.get("/my")
def get_my_driver_vehicle_and_docs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the signed-in Driver's full profile, vehicle specs, documents, and expiry alerts."""
    driver = current_user.driver_profile
    if not driver:
        return {
            "profile": None,
            "vehicle": None,
            "documents": [],
            "alerts": [],
            "allowed_document_types": sorted(ALLOWED_DOC_TYPES),
        }

    vehicle = (
        db.query(Vehicle)
        .filter(Vehicle.assigned_driver_id == driver.id)
        .order_by(Vehicle.id.asc())
        .first()
    )
    docs = (
        db.query(VehicleDocument)
        .filter(VehicleDocument.vehicle_id == vehicle.id)
        .order_by(VehicleDocument.document_type.asc(), VehicleDocument.uploaded_at.desc())
        .all()
        if vehicle
        else []
    )
    doc_rows = [serialize_document(d) for d in docs]
    alerts = []
    today = date.today()
    if driver.license_expiry_date:
        days = (driver.license_expiry_date - today).days
        if days < 0:
            alerts.append({"level": "critical", "label": "Driving Licence expired", "date": driver.license_expiry_date.isoformat()})
        elif days <= 30:
            alerts.append({"level": "warning", "label": f"Driving Licence expires in {days} day(s)", "date": driver.license_expiry_date.isoformat()})

    for d in doc_rows:
        if d["expiry_status"] == "expired":
            alerts.append({"level": "critical", "label": f"{d['document_type']} expired", "date": d["expiry_date"]})
        elif d["expiry_status"] == "expiring_soon":
            alerts.append({"level": "warning", "label": f"{d['document_type']} expires in {d['days_until_expiry']} day(s)", "date": d["expiry_date"]})

    return {
        "profile": {
            "id": driver.id,
            "code": driver.code,
            "full_name": driver.full_name,
            "phone": driver.phone,
            "email": current_user.email,
            "license_number": driver.license_number,
            "license_expiry_date": driver.license_expiry_date.isoformat() if driver.license_expiry_date else None,
            "experience_years": driver.experience_years,
            "emergency_contact": driver.emergency_contact,
            "status": driver.status,
            "approval_status": current_user.approval_status,
        },
        "vehicle": serialize_vehicle(vehicle, include_cargo=False) if vehicle else None,
        "documents": doc_rows,
        "alerts": alerts,
        "allowed_document_types": sorted(ALLOWED_DOC_TYPES),
    }


@router.post("/my/vehicle")
def save_my_vehicle(
    payload: DriverVehicleRegistration,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Driver", "Administrator")),
):
    """Create or update the signed-in Driver's vehicle profile (resets verification to Pending)."""
    driver = current_user.driver_profile
    if not driver:
        raise HTTPException(status_code=400, detail="No driver profile is linked to this account.")

    reg = payload.registration_number.strip().upper()
    existing_driver_veh = (
        db.query(Vehicle).filter(Vehicle.assigned_driver_id == driver.id).order_by(Vehicle.id.asc()).first()
    )
    dup = db.query(Vehicle).filter(Vehicle.registration_number == reg).first()
    if dup and (not existing_driver_veh or dup.id != existing_driver_veh.id):
        raise HTTPException(status_code=400, detail="This vehicle registration number is already registered.")

    if existing_driver_veh:
        v = existing_driver_veh
        v.registration_number = reg
        v.vehicle_type = payload.vehicle_type
        v.manufacturer = payload.manufacturer
        v.model = payload.model
        v.manufacturing_year = payload.manufacturing_year
        v.max_capacity_tons = max(float(payload.max_capacity_tons), float(v.current_cargo_tons or 0))
        v.num_axles = payload.num_axles
        v.length_m = payload.length_m
        v.width_m = payload.width_m
        v.height_m = payload.height_m
        v.ownership_type = payload.ownership_type
        v.verification_status = "Pending"
        v.verification_notes = "Updated by driver — awaiting re-verification."
        action_word = "updated"
    else:
        v = Vehicle(
            code=f"VEH-{uuid.uuid4().hex[:6].upper()}",
            registration_number=reg,
            vehicle_type=payload.vehicle_type,
            manufacturer=payload.manufacturer,
            model=payload.model,
            manufacturing_year=payload.manufacturing_year,
            max_capacity_tons=float(payload.max_capacity_tons),
            current_cargo_tons=0.0,
            num_axles=payload.num_axles,
            length_m=payload.length_m,
            width_m=payload.width_m,
            height_m=payload.height_m,
            ownership_type=payload.ownership_type,
            verification_status="Pending",
            assigned_driver_id=driver.id,
            assigned_depot_id=None,
            latitude=16.5062,
            longitude=80.6480,
            status="Pending Verification",
        )
        db.add(v)
        db.flush()
        action_word = "submitted"

    db.add(
        Notification(
            target_role="Administrator",
            notif_type="info",
            title=f"Vehicle {action_word}: {v.registration_number}",
            message=f"Driver {driver.full_name} {action_word} {v.vehicle_type} ({v.max_capacity_tons} MT) for verification.",
            entity_type="vehicle",
            entity_id=v.id,
            related_vehicle_id=v.id,
            action_page="admin",
        )
    )
    db.commit()
    db.refresh(v)
    return serialize_vehicle(v, include_cargo=False)


@router.get("/vehicle/{vehicle_id}")
def list_vehicle_documents(
    vehicle_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    _ensure_can_access_vehicle(current_user, v)
    docs = (
        db.query(VehicleDocument)
        .filter(VehicleDocument.vehicle_id == vehicle_id)
        .order_by(VehicleDocument.uploaded_at.desc())
        .all()
    )
    return [serialize_document(d) for d in docs]


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_vehicle_document(
    vehicle_id: int = Form(...),
    document_type: str = Form(...),
    expiry_date: Optional[str] = Form(default=None),
    replace_id: Optional[int] = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload or replace a vehicle document (PDF/JPG/PNG/WEBP, max 5 MB). Stored privately in DB."""
    if document_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid document type. Allowed: {', '.join(sorted(ALLOWED_DOC_TYPES))}",
        )
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    _ensure_can_access_vehicle(current_user, v)

    content_type = (file.content_type or "").lower().strip()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Only PDF, JPG, PNG, and WEBP files are allowed.")

    raw = await file.read()
    if not raw or len(raw) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="File must be non-empty and at most 5 MB.")
    if not _validate_file_magic(raw, content_type):
        raise HTTPException(status_code=400, detail="File content does not match the declared file type.")

    parsed_exp: Optional[date] = None
    if expiry_date and expiry_date.strip():
        try:
            parsed_exp = date.fromisoformat(expiry_date.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid expiry date format (use YYYY-MM-DD).")

    safe_name = (file.filename or f"{document_type}{ALLOWED_CONTENT_TYPES[content_type]}").replace("\\", "/").split("/")[-1][:200]

    doc: Optional[VehicleDocument] = None
    if replace_id:
        doc = (
            db.query(VehicleDocument)
            .filter(VehicleDocument.id == replace_id, VehicleDocument.vehicle_id == v.id)
            .first()
        )
    if doc:
        doc.document_type = document_type
        doc.file_name = safe_name
        doc.content_type = content_type
        doc.file_size_bytes = len(raw)
        doc.file_bytes = raw
        doc.expiry_date = parsed_exp
        doc.verification_status = "Pending"
        doc.verification_notes = None
        doc.verified_at = None
        doc.verified_by_user_id = None
        doc.updated_at = utcnow()
    else:
        doc = VehicleDocument(
            vehicle_id=v.id,
            driver_id=v.assigned_driver_id,
            document_type=document_type,
            file_name=safe_name,
            content_type=content_type,
            file_size_bytes=len(raw),
            file_bytes=raw,
            expiry_date=parsed_exp,
            verification_status="Pending",
        )
        db.add(doc)
    db.flush()

    db.add(
        Notification(
            target_role="Administrator",
            notif_type="info",
            title=f"Document uploaded: {document_type} ({v.registration_number})",
            message=f"{current_user.full_name} uploaded {safe_name} for vehicle {v.registration_number}. Review & verify in Admin console.",
            entity_type="vehicle_document",
            entity_id=doc.id,
            related_vehicle_id=v.id,
            action_page="admin",
        )
    )
    db.commit()
    db.refresh(doc)
    return serialize_document(doc)


@router.get("/{doc_id}/file")
def download_document_file(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Serve private document bytes strictly after RBAC ownership verification."""
    doc = db.query(VehicleDocument).filter(VehicleDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    _ensure_can_access_vehicle(current_user, doc.vehicle)
    return Response(
        content=bytes(doc.file_bytes),
        media_type=doc.content_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc.file_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{doc_id}")
def delete_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    doc = db.query(VehicleDocument).filter(VehicleDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    _ensure_can_access_vehicle(current_user, doc.vehicle)
    db.delete(doc)
    db.commit()
    return {"deleted": True, "id": doc_id}


@router.post("/check-expiry")
def check_document_expiry_notifications(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    """Scan all vehicle documents for expired / soon-to-expire dates and emit real notifications."""
    today = date.today()
    docs = db.query(VehicleDocument).filter(VehicleDocument.expiry_date.isnot(None)).all()
    created = 0
    for doc in docs:
        days = (doc.expiry_date - today).days
        if days > 30:
            continue
        reg = doc.vehicle.registration_number if doc.vehicle else f"VEH#{doc.vehicle_id}"
        is_expired = days < 0
        title = (
            f"Expired document: {doc.document_type} ({reg})"
            if is_expired
            else f"Expiring soon: {doc.document_type} ({reg})"
        )
        exists = (
            db.query(Notification)
            .filter(
                Notification.entity_type == "vehicle_document_expiry",
                Notification.entity_id == doc.id,
                Notification.title == title,
            )
            .first()
        )
        if exists:
            continue
        msg = (
            f"{doc.document_type} for {reg} expired on {doc.expiry_date.isoformat()}."
            if is_expired
            else f"{doc.document_type} for {reg} expires in {days} day(s) ({doc.expiry_date.isoformat()})."
        )
        db.add(
            Notification(
                target_role="Administrator",
                notif_type="emergency" if is_expired else "warning",
                title=title,
                message=msg,
                entity_type="vehicle_document_expiry",
                entity_id=doc.id,
                related_vehicle_id=doc.vehicle_id,
                action_page="admin",
            )
        )
        if doc.driver and doc.driver.user_id:
            db.add(
                Notification(
                    user_id=doc.driver.user_id,
                    target_role="Driver",
                    notif_type="emergency" if is_expired else "warning",
                    title=title,
                    message=msg,
                    entity_type="vehicle_document_expiry",
                    entity_id=doc.id,
                    related_vehicle_id=doc.vehicle_id,
                    action_page="driver-portal",
                )
            )
        created += 1
    db.commit()
    return {"checked": len(docs), "notifications_created": created}
