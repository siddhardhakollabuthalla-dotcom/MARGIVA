"""Depot registration, multi-depot RBAC, approval workflow, documents, manager assignments & transfers."""

from __future__ import annotations

import math
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import (
    Delivery,
    Depot,
    DepotApprovalHistory,
    DepotDocument,
    DepotManagerAssignment,
    Goods,
    Inventory,
    Notification,
    User,
    Vehicle,
    VehicleDepotTransfer,
    utcnow,
)
from ..schemas import (
    DepotApprovalAction,
    DepotCreate,
    DepotManagerAssignRequest,
    DepotRegisterRequest,
    DepotUpdate,
    DepotVehicleTransferRequest,
    InventoryAdjust,
)
from ..services.fleet_service import serialize_depot, serialize_vehicle

router = APIRouter(prefix="/api/depots", tags=["Depots"])

ALLOWED_DEPOT_DOC_TYPES = {
    "Registration Certificate",
    "Ownership / Lease Document",
    "Address Proof",
    "Depot Photograph",
    "Infrastructure Photograph",
    "Other",
}

ALLOWED_CONTENT_TYPES = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}

MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB

CRITICAL_REVERIFICATION_FIELDS = {
    "address",
    "city",
    "district",
    "state",
    "pincode",
    "latitude",
    "longitude",
    "loading_capacity_tons",
    "infrastructure_details",
    "operational_capacity",
}


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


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


def _user_can_access_depot(db: Session, user: User, depot: Depot) -> bool:
    role_name = user.role.name if user.role else "Customer"
    if role_name in {"Administrator", "Logistics Manager"}:
        return True
    if role_name == "Depot Manager":
        if depot.manager_id == user.id or user.managed_depot_id == depot.id:
            return True
        assigned = (
            db.query(DepotManagerAssignment)
            .filter(
                DepotManagerAssignment.depot_id == depot.id,
                DepotManagerAssignment.manager_id == user.id,
                DepotManagerAssignment.assignment_status == "Active",
            )
            .first()
        )
        return assigned is not None
    if role_name == "Driver":
        return (depot.approval_status or "Approved") == "Approved"
    return False


def _assigned_depot_ids(db: Session, user: User) -> set[int]:
    ids: set[int] = set()
    if user.managed_depot_id:
        ids.add(user.managed_depot_id)
    for d in db.query(Depot.id).filter(Depot.manager_id == user.id).all():
        ids.add(d[0])
    for a in (
        db.query(DepotManagerAssignment.depot_id)
        .filter(
            DepotManagerAssignment.manager_id == user.id,
            DepotManagerAssignment.assignment_status == "Active",
        )
        .all()
    ):
        ids.add(a[0])
    return ids


def _gen_depot_code(db: Session, city: str | None, state: str | None) -> str:
    prefix = (city or state or "DEP").strip().upper()[:3]
    prefix = "".join(ch for ch in prefix if ch.isalnum()) or "DEP"
    for _ in range(20):
        code = f"DEP-{prefix}-{uuid.uuid4().hex[:4].upper()}"
        if not db.query(Depot).filter(Depot.code == code).first():
            return code
    return f"DEP-{uuid.uuid4().hex[:6].upper()}"


def _notify_reviewers(db: Session, depot: Depot, title: str, message: str, notif_type: str = "warning") -> None:
    for role in ("Administrator", "Logistics Manager"):
        db.add(
            Notification(
                target_role=role,
                notif_type=notif_type,
                title=title,
                message=message,
                entity_type="depot",
                entity_id=depot.id,
                action_page="depot-approvals",
            )
        )


def _notify_depot_managers(db: Session, depot: Depot, title: str, message: str, notif_type: str = "info") -> None:
    mgr_ids: set[int] = set()
    if depot.manager_id:
        mgr_ids.add(depot.manager_id)
    for a in depot.manager_assignments or []:
        if a.assignment_status == "Active":
            mgr_ids.add(a.manager_id)
    for mid in mgr_ids:
        db.add(
            Notification(
                user_id=mid,
                target_role="Depot Manager",
                notif_type=notif_type,
                title=title,
                message=message,
                entity_type="depot",
                entity_id=depot.id,
                action_page="depots",
            )
        )


@router.get("")
def list_depots(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    state: Optional[str] = None,
    district: Optional[str] = None,
    q: Optional[str] = None,
    include_details: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    role_name = current_user.role.name if current_user.role else "Customer"
    query = db.query(Depot)
    if role_name == "Depot Manager":
        allowed_ids = _assigned_depot_ids(db, current_user)
        if not allowed_ids:
            return []
        query = query.filter(Depot.id.in_(allowed_ids))
    elif role_name == "Driver":
        query = query.filter(Depot.approval_status == "Approved")

    if status_filter:
        query = query.filter(Depot.approval_status == status_filter)
    if state:
        query = query.filter(Depot.state.ilike(f"%{state.strip()}%"))
    if district:
        query = query.filter(Depot.district.ilike(f"%{district.strip()}%"))
    if q:
        term = f"%{q.strip()}%"
        query = query.filter(Depot.name.ilike(term) | Depot.code.ilike(term) | Depot.city.ilike(term))

    depots = query.order_by(Depot.id.desc()).all()
    return [serialize_depot(d, include_details=include_details) for d in depots]


@router.get("/my")
def list_my_depots(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Depot Manager", "Logistics Manager", "Administrator")),
):
    role_name = current_user.role.name if current_user.role else "Customer"
    allowed_ids = _assigned_depot_ids(db, current_user)
    if role_name in {"Administrator", "Logistics Manager"} and not allowed_ids:
        depots = db.query(Depot).order_by(Depot.id.desc()).all()
    elif not allowed_ids:
        return []
    else:
        depots = db.query(Depot).filter(Depot.id.in_(allowed_ids)).order_by(Depot.id.desc()).all()
    return [serialize_depot(d, include_details=True) for d in depots]


@router.get("/network/summary")
def network_summary(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depots = db.query(Depot).order_by(Depot.id.desc()).all()
    vehicles = db.query(Vehicle).all()
    deliveries = db.query(Delivery).all()
    transfers = (
        db.query(VehicleDepotTransfer)
        .order_by(VehicleDepotTransfer.transferred_at.desc())
        .limit(30)
        .all()
    )
    mgr_users = (
        db.query(User)
        .filter(User.is_active.is_(True), User.approval_status == "Approved")
        .order_by(User.full_name.asc())
        .all()
    )
    depot_managers = [
        {"id": u.id, "full_name": u.full_name, "email": u.email, "role": u.role.name if u.role else ""}
        for u in mgr_users
        if u.role and u.role.name in {"Depot Manager", "Logistics Manager", "Administrator"}
    ]

    approved = [d for d in depots if (d.approval_status or "Approved") == "Approved"]
    pending = [d for d in depots if d.approval_status == "Pending"]
    rejected = [d for d in depots if d.approval_status == "Rejected"]
    suspended = [d for d in depots if d.approval_status == "Suspended"]

    unique_drivers = {v.assigned_driver_id for v in vehicles if v.assigned_driver_id}
    avail_cap = round(
        sum(
            max(0.0, float(v.max_capacity_tons) - float(v.current_cargo_tons))
            for v in vehicles
            if v.status in {"Available", "Idle"} and (v.verification_status or "Verified") == "Verified"
        ),
        2,
    )
    states = sorted({d.state for d in depots if d.state})
    districts = sorted({d.district for d in depots if d.district})

    shipments_by_depot: dict[int, int] = {}
    for dl in deliveries:
        shipments_by_depot[dl.depot_id] = shipments_by_depot.get(dl.depot_id, 0) + 1

    serialized = []
    for d in depots:
        s = serialize_depot(d, include_details=True)
        s["shipments_count"] = shipments_by_depot.get(d.id, 0)
        serialized.append(s)

    return {
        "kpis": {
            "total_depots": len(depots),
            "approved_depots": len(approved),
            "pending_depots": len(pending),
            "rejected_depots": len(rejected),
            "suspended_depots": len(suspended),
            "total_vehicles": len(vehicles),
            "available_vehicle_capacity_tons": avail_cap,
            "total_drivers": len(unique_drivers),
        },
        "states": states,
        "districts": districts,
        "managers": depot_managers,
        "depots": serialized,
        "recent_transfers": [
            {
                "id": t.id,
                "vehicle_id": t.vehicle_id,
                "vehicle_registration": t.vehicle.registration_number if t.vehicle else None,
                "from_depot_name": t.from_depot.name if t.from_depot else "Unassigned",
                "to_depot_name": t.to_depot.name if t.to_depot else "Unassigned",
                "reason": t.reason,
                "actor_email": t.actor.email if t.actor else "System",
                "transferred_at": t.transferred_at.isoformat() if t.transferred_at else None,
            }
            for t in transfers
        ],
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_depot(
    payload: DepotRegisterRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Depot Manager", "Logistics Manager", "Administrator")),
):
    """Depot Manager registers a new depot (always starts PENDING until Logistics Manager / Admin approves)."""
    # Duplicate detection: same name+city OR within 0.3 km GPS
    possible_dups = []
    for ex in db.query(Depot).all():
        same_name_city = (
            ex.name.strip().lower() == payload.name.strip().lower()
            and (ex.city or "").strip().lower() == payload.city.strip().lower()
        )
        dist = _haversine_km(payload.latitude, payload.longitude, ex.latitude, ex.longitude)
        if same_name_city or dist < 0.3:
            possible_dups.append(f"{ex.code} ({ex.name}, {dist:.2f} km away)")

    code = _gen_depot_code(db, payload.city, payload.state)
    depot = Depot(
        code=code,
        name=payload.name.strip(),
        depot_type=payload.depot_type,
        description=payload.description,
        year_established=payload.year_established,
        operating_status=payload.operating_status or "Active",
        country=payload.country or "India",
        state=payload.state.strip(),
        district=payload.district.strip(),
        city=payload.city.strip(),
        address=payload.address.strip(),
        pincode=payload.pincode.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        contact_phone=payload.contact_phone.strip(),
        contact_email=payload.contact_email.strip().lower(),
        manager_id=current_user.id,
        manager_name=payload.manager_name or current_user.full_name,
        alt_contact_person=payload.alt_contact_person,
        emergency_contact=payload.emergency_contact,
        loading_capacity_tons=float(payload.loading_capacity_tons),
        infrastructure_details=payload.infrastructure_details or {},
        operational_capacity=payload.operational_capacity or {},
        # ALWAYS start Pending — even Depot Managers cannot self-approve!
        approval_status="Pending",
    )
    db.add(depot)
    db.flush()

    db.add(
        DepotManagerAssignment(
            depot_id=depot.id,
            manager_id=current_user.id,
            assigned_by_user_id=current_user.id,
            assignment_status="Active",
        )
    )
    if not current_user.managed_depot_id:
        current_user.managed_depot_id = depot.id

    dup_note = f" | Possible duplicate flagged: {'; '.join(possible_dups)}" if possible_dups else ""
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Submitted",
            previous_status=None,
            new_status="Pending",
            performed_by_user_id=current_user.id,
            reason=f"Registered by {current_user.full_name} ({current_user.email}).{dup_note}",
        )
    )
    _notify_reviewers(
        db,
        depot,
        title=f"Pending depot approval: {depot.name} ({depot.code})",
        message=(
            f"{current_user.full_name} submitted {depot.depot_type} in {depot.city}, {depot.state}. "
            f"Daily loading cap: {depot.loading_capacity_tons} MT.{dup_note}"
        ),
        notif_type="warning",
    )
    db.commit()
    db.refresh(depot)
    res = serialize_depot(depot, include_details=True)
    res["possible_duplicates"] = possible_dups
    return res


@router.get("/{depot_id}")
def get_depot(
    depot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="You are not authorized to access this depot.")
    return serialize_depot(depot, include_details=True)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_depot(
    payload: DepotCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    if db.query(Depot).filter(Depot.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Depot code already exists.")
    depot = Depot(
        **payload.model_dump(),
        approval_status="Approved",
        approved_by_user_id=admin.id,
        approved_at=utcnow(),
    )
    db.add(depot)
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot)


@router.put("/{depot_id}")
def update_depot(
    depot_id: int,
    payload: DepotUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="You are not authorized to edit this depot.")

    updates = payload.model_dump(exclude_unset=True)
    role_name = current_user.role.name if current_user.role else "Customer"
    critical_changed = [k for k in updates if k in CRITICAL_REVERIFICATION_FIELDS]

    for k, v in updates.items():
        setattr(depot, k, v)

    # Important edits by a Depot Manager on an Approved depot trigger reverification
    reverification_triggered = False
    if role_name == "Depot Manager" and depot.approval_status == "Approved" and critical_changed:
        prev = depot.approval_status
        depot.approval_status = "Pending"
        reverification_triggered = True
        db.add(
            DepotApprovalHistory(
                depot_id=depot.id,
                action="Reverification Required",
                previous_status=prev,
                new_status="Pending",
                performed_by_user_id=current_user.id,
                reason=f"Critical fields updated by manager: {', '.join(critical_changed)}.",
            )
        )
        _notify_reviewers(
            db,
            depot,
            title=f"Reverification needed: {depot.name} ({depot.code})",
            message=f"{current_user.full_name} updated {', '.join(critical_changed)} on an approved depot.",
            notif_type="warning",
        )

    db.commit()
    db.refresh(depot)
    out = serialize_depot(depot, include_details=True)
    out["reverification_triggered"] = reverification_triggered
    return out


@router.post("/{depot_id}/request-reverification")
def request_reverification(
    depot_id: int,
    payload: DepotApprovalAction | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Depot Manager", "Logistics Manager", "Administrator")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="You are not authorized to access this depot.")
    prev = depot.approval_status
    depot.approval_status = "Pending"
    depot.rejection_reason = None
    depot.info_request_message = None
    note = (payload.reason or payload.message) if payload else "Manager requested reverification."
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Reverification Requested",
            previous_status=prev,
            new_status="Pending",
            performed_by_user_id=current_user.id,
            reason=note,
        )
    )
    _notify_reviewers(
        db,
        depot,
        title=f"Reverification requested: {depot.name} ({depot.code})",
        message=f"{current_user.full_name} requested reverification. {note}",
        notif_type="warning",
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/approve")
def approve_depot(
    depot_id: int,
    payload: DepotApprovalAction | None = None,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    prev = depot.approval_status
    depot.approval_status = "Approved"
    depot.operating_status = "Active"
    depot.rejection_reason = None
    depot.info_request_message = None
    depot.approved_by_user_id = reviewer.id
    depot.approved_at = utcnow()
    note = (payload.reason or payload.message) if payload else "Verified and approved."
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Approved",
            previous_status=prev,
            new_status="Approved",
            performed_by_user_id=reviewer.id,
            reason=note,
        )
    )
    _notify_depot_managers(
        db,
        depot,
        title=f"Depot approved: {depot.name} ({depot.code})",
        message=f"Your depot was approved by {reviewer.full_name} and is now active for optimization.",
        notif_type="success",
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/reject")
def reject_depot(
    depot_id: int,
    payload: DepotApprovalAction,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    reason = (payload.reason or payload.message or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Rejection reason is required.")
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    prev = depot.approval_status
    depot.approval_status = "Rejected"
    depot.rejection_reason = reason
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Rejected",
            previous_status=prev,
            new_status="Rejected",
            performed_by_user_id=reviewer.id,
            reason=reason,
        )
    )
    _notify_depot_managers(
        db,
        depot,
        title=f"Depot rejected: {depot.name} ({depot.code})",
        message=f"Rejected by {reviewer.full_name}. Reason: {reason}",
        notif_type="warning",
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/request-info")
def request_more_info(
    depot_id: int,
    payload: DepotApprovalAction,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    message = (payload.message or payload.reason or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Please enter the information requested from the manager.")
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    prev = depot.approval_status
    depot.approval_status = "Pending"
    depot.info_request_message = message
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Info Requested",
            previous_status=prev,
            new_status="Pending",
            performed_by_user_id=reviewer.id,
            reason=message,
        )
    )
    _notify_depot_managers(
        db,
        depot,
        title=f"Action needed: {depot.name} ({depot.code})",
        message=f"{reviewer.full_name} requested more information: {message}",
        notif_type="warning",
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/suspend")
def suspend_depot(
    depot_id: int,
    payload: DepotApprovalAction | None = None,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    prev = depot.approval_status
    reason = (payload.reason or payload.message) if payload else "Suspended by reviewer."
    depot.approval_status = "Suspended"
    depot.operating_status = "Suspended"
    depot.rejection_reason = reason
    db.add(
        DepotApprovalHistory(
            depot_id=depot.id,
            action="Suspended",
            previous_status=prev,
            new_status="Suspended",
            performed_by_user_id=reviewer.id,
            reason=reason,
        )
    )
    _notify_depot_managers(
        db,
        depot,
        title=f"Depot suspended: {depot.name} ({depot.code})",
        message=f"Suspended by {reviewer.full_name}. Reason: {reason}",
        notif_type="emergency",
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/documents", status_code=status.HTTP_201_CREATED)
async def upload_depot_document(
    depot_id: int,
    document_type: str = Form(...),
    replace_id: Optional[int] = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Depot Manager", "Logistics Manager", "Administrator")),
):
    if document_type not in ALLOWED_DEPOT_DOC_TYPES:
        raise HTTPException(status_code=400, detail=f"Allowed types: {', '.join(sorted(ALLOWED_DEPOT_DOC_TYPES))}")
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="Not authorized to upload documents for this depot.")

    content_type = (file.content_type or "").lower().strip()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Only PDF, JPG, PNG, and WEBP files are allowed.")
    raw = await file.read()
    if not raw or len(raw) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="File must be non-empty and at most 5 MB.")
    if not _validate_file_magic(raw, content_type):
        raise HTTPException(status_code=400, detail="File content does not match declared file type.")

    safe_name = (file.filename or f"{document_type}{ALLOWED_CONTENT_TYPES[content_type]}").replace("\\", "/").split("/")[-1][:200]
    doc = (
        db.query(DepotDocument)
        .filter(DepotDocument.id == replace_id, DepotDocument.depot_id == depot.id)
        .first()
        if replace_id
        else None
    )
    if doc:
        doc.document_type = document_type
        doc.file_name = safe_name
        doc.content_type = content_type
        doc.file_size_bytes = len(raw)
        doc.file_bytes = raw
        doc.verification_status = "Pending"
        doc.verification_notes = None
        doc.updated_at = utcnow()
    else:
        doc = DepotDocument(
            depot_id=depot.id,
            document_type=document_type,
            file_name=safe_name,
            content_type=content_type,
            file_size_bytes=len(raw),
            file_bytes=raw,
            verification_status="Pending",
            uploaded_by_user_id=current_user.id,
        )
        db.add(doc)
    db.flush()
    _notify_reviewers(
        db,
        depot,
        title=f"Depot document uploaded: {depot.code}",
        message=f"{current_user.full_name} uploaded {document_type} ({safe_name}) for {depot.name}.",
        notif_type="info",
    )
    db.commit()
    db.refresh(doc)
    return {
        "id": doc.id,
        "depot_id": doc.depot_id,
        "document_type": doc.document_type,
        "file_name": doc.file_name,
        "content_type": doc.content_type,
        "file_size_bytes": doc.file_size_bytes,
        "verification_status": doc.verification_status,
        "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
    }


@router.get("/{depot_id}/documents/{doc_id}/file")
def download_depot_document(
    depot_id: int,
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Depot Manager", "Logistics Manager", "Administrator")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="Not authorized to access this depot's documents.")
    doc = db.query(DepotDocument).filter(DepotDocument.id == doc_id, DepotDocument.depot_id == depot_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    return Response(
        content=bytes(doc.file_bytes),
        media_type=doc.content_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc.file_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.post("/{depot_id}/documents/{doc_id}/verify")
def verify_depot_document(
    depot_id: int,
    doc_id: int,
    payload: DepotApprovalAction,
    verification_status: str = Query(pattern="^(Pending|Verified|Rejected)$"),
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    doc = db.query(DepotDocument).filter(DepotDocument.id == doc_id, DepotDocument.depot_id == depot_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    doc.verification_status = verification_status
    doc.verification_notes = payload.reason or payload.message
    db.commit()
    return {"id": doc.id, "verification_status": doc.verification_status, "verification_notes": doc.verification_notes}


@router.post("/{depot_id}/assign-manager")
def assign_manager(
    depot_id: int,
    payload: DepotManagerAssignRequest,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    mgr = db.query(User).filter(User.id == payload.manager_id).first()
    if not mgr:
        raise HTTPException(status_code=404, detail="Manager user not found.")
    existing = (
        db.query(DepotManagerAssignment)
        .filter(DepotManagerAssignment.depot_id == depot_id, DepotManagerAssignment.manager_id == mgr.id)
        .first()
    )
    if existing:
        existing.assignment_status = "Active"
    else:
        db.add(
            DepotManagerAssignment(
                depot_id=depot_id,
                manager_id=mgr.id,
                assigned_by_user_id=reviewer.id,
                assignment_status="Active",
            )
        )
    depot.manager_id = mgr.id
    depot.manager_name = mgr.full_name
    db.add(
        Notification(
            user_id=mgr.id,
            target_role="Depot Manager",
            notif_type="info",
            title=f"Assigned depot: {depot.name} ({depot.code})",
            message=f"{reviewer.full_name} assigned you to manage {depot.name}.",
            entity_type="depot",
            entity_id=depot.id,
            action_page="depots",
        )
    )
    db.commit()
    db.refresh(depot)
    return serialize_depot(depot, include_details=True)


@router.post("/{depot_id}/transfer-vehicle")
def transfer_vehicle_to_depot(
    depot_id: int,
    payload: DepotVehicleTransferRequest,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    """Move a registered vehicle atomically to an APPROVED depot (never double-counted across depots)."""
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Target depot not found.")
    if (depot.approval_status or "Approved") != "Approved":
        raise HTTPException(status_code=400, detail="Vehicles can only be assigned to an APPROVED depot.")
    veh = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id).first()
    if not veh:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if veh.assigned_depot_id == depot.id:
        raise HTTPException(status_code=400, detail="Vehicle is already assigned to this depot.")

    from_id = veh.assigned_depot_id
    veh.assigned_depot_id = depot.id
    db.add(
        VehicleDepotTransfer(
            vehicle_id=veh.id,
            from_depot_id=from_id,
            to_depot_id=depot.id,
            transferred_by_user_id=reviewer.id,
            reason=payload.reason or f"Transferred to {depot.name} ({depot.code})",
        )
    )
    db.commit()
    db.refresh(veh)
    return serialize_vehicle(veh, include_cargo=False)


@router.get("/{depot_id}/vehicles")
def get_depot_vehicles(
    depot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="Not authorized to view this depot's vehicles.")
    return [serialize_vehicle(v, include_cargo=False) for v in depot.vehicles]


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
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")
    if not _user_can_access_depot(db, current_user, depot):
        raise HTTPException(status_code=403, detail="Not authorized to manage this depot's inventory.")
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
