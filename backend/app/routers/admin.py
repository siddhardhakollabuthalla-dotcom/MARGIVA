"""Administrator console API: approve/reject role requests, manage driver & depot emails & permissions."""

from __future__ import annotations

import secrets
import uuid
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload, selectinload

from ..auth import DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG, hash_password, require_roles
from ..database import get_db
from ..models import ApprovalHistory, Depot, Driver, Notification, Role, User, Vehicle, VehicleDocument, utcnow
from ..schemas import (
    ApprovalActionRequest,
    DepotAccountUpdate,
    DocumentVerificationUpdate,
    DriverAccountUpdate,
    UserPermissionsUpdate,
    VehicleVerificationUpdate,
)
from ..services.fleet_service import serialize_vehicle
from .documents import serialize_document

router = APIRouter(prefix="/api/admin", tags=["Admin Console"])

APPROVABLE_ROLE_NAMES = {"Driver", "Depot Manager", "Logistics Manager", "Customer"}


def _effective_permissions(user: User | None, role_name: str) -> Dict[str, bool]:
    defaults = dict(DEFAULT_ROLE_PERMISSIONS.get(role_name, {}))
    stored = user.permissions if user and isinstance(user.permissions, dict) else {}
    result = {p["key"]: bool(defaults.get(p["key"], False)) for p in PERMISSION_CATALOG}
    for k, v in stored.items():
        if k in result:
            result[k] = bool(v)
    return result


def _ensure_role(db: Session, role_name: str) -> Role:
    role = db.query(Role).filter(Role.name == role_name).first()
    if not role:
        role = Role(name=role_name, description=f"{role_name} role")
        db.add(role)
        db.flush()
    return role


def _serialize_driver_admin(d: Driver) -> Dict:
    u = d.user
    role_name = u.role.name if (u and u.role) else "Driver"
    veh = d.assigned_vehicles[0] if d.assigned_vehicles else None
    return {
        "driver_id": d.id,
        "code": d.code,
        "full_name": d.full_name,
        "phone": d.phone,
        "license_number": d.license_number,
        "license_expiry_date": d.license_expiry_date.isoformat() if d.license_expiry_date else None,
        "emergency_contact": d.emergency_contact,
        "experience_years": d.experience_years,
        "driver_status": d.status,
        "assigned_vehicle_id": veh.id if veh else None,
        "assigned_vehicle_reg": veh.registration_number if veh else None,
        "vehicle_verification_status": veh.verification_status if veh else None,
        "user_id": u.id if u else None,
        "email": u.email if u else None,
        "role": role_name,
        "approval_status": u.approval_status if u else "Approved",
        "is_active": bool(u.is_active) if u else False,
        "has_login": u is not None,
        "permissions": _effective_permissions(u, role_name),
    }


def _serialize_depot_admin(
    db: Session,
    dep: Depot,
    users_by_depot: Dict[int, User] | None = None,
    users_by_email: Dict[str, User] | None = None,
) -> Dict:
    if users_by_depot is not None:
        u = users_by_depot.get(dep.id)
    else:
        u = db.query(User).filter(User.managed_depot_id == dep.id).order_by(User.id.asc()).first()
    if not u and dep.contact_email:
        email_key = dep.contact_email.lower()
        if users_by_email is not None:
            u = users_by_email.get(email_key)
        else:
            u = db.query(User).filter(User.email == email_key).first()
    role_name = u.role.name if (u and u.role) else "Depot Manager"
    return {
        "depot_id": dep.id,
        "code": dep.code,
        "name": dep.name,
        "address": dep.address,
        "operating_status": dep.operating_status,
        "assigned_trucks_count": len(dep.vehicles),
        "user_id": u.id if u else None,
        "email": u.email if u else dep.contact_email,
        "contact_email": dep.contact_email,
        "role": role_name,
        "approval_status": u.approval_status if u else "Approved",
        "is_active": bool(u.is_active) if u else False,
        "has_login": u is not None,
        "permissions": _effective_permissions(u, role_name),
    }


def _serialize_user_admin(u: User) -> Dict:
    role_name = u.role.name if u.role else "Customer"
    return {
        "id": u.id,
        "email": u.email,
        "full_name": u.full_name,
        "phone": u.phone,
        "role": role_name,
        "approval_status": u.approval_status or "Approved",
        "requested_role": u.requested_role,
        "requested_depot_id": u.requested_depot_id,
        "requested_depot_name": u.requested_depot.name if u.requested_depot else None,
        "rejection_reason": u.rejection_reason,
        "approved_at": u.approved_at.isoformat() if u.approved_at else None,
        "is_active": u.is_active,
        "driver_id": u.driver_profile.id if u.driver_profile else None,
        "driver_license_number": u.driver_profile.license_number if u.driver_profile else None,
        "driver_license_expiry": u.driver_profile.license_expiry_date.isoformat() if (u.driver_profile and u.driver_profile.license_expiry_date) else None,
        "driver_experience_years": u.driver_profile.experience_years if u.driver_profile else None,
        "driver_emergency_contact": u.driver_profile.emergency_contact if u.driver_profile else None,
        "driver_vehicle": serialize_vehicle(u.driver_profile.assigned_vehicles[0], include_cargo=False)
        if (u.driver_profile and u.driver_profile.assigned_vehicles)
        else None,
        "customer_id": u.customer_id,
        "managed_depot_id": u.managed_depot_id,
        "managed_depot_name": u.managed_depot.name if u.managed_depot else None,
        "permissions": _effective_permissions(u, role_name),
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


@router.get("/overview")
def admin_overview(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator")),
):
    users = (
        db.query(User)
        .options(
            joinedload(User.role),
            joinedload(User.requested_depot),
            joinedload(User.managed_depot),
            joinedload(User.driver_profile)
            .selectinload(Driver.assigned_vehicles)
            .selectinload(Vehicle.documents),
        )
        .order_by(User.id.asc())
        .all()
    )
    drivers = (
        db.query(Driver)
        .options(
            joinedload(Driver.user).joinedload(User.role),
            selectinload(Driver.assigned_vehicles),
        )
        .order_by(Driver.id.asc())
        .all()
    )
    depots = db.query(Depot).options(selectinload(Depot.vehicles)).order_by(Depot.id.asc()).all()
    vehicles = (
        db.query(Vehicle)
        .options(
            joinedload(Vehicle.driver),
            joinedload(Vehicle.depot),
            selectinload(Vehicle.documents),
        )
        .order_by(Vehicle.id.desc())
        .all()
    )
    docs = (
        db.query(VehicleDocument)
        .options(joinedload(VehicleDocument.vehicle), joinedload(VehicleDocument.driver))
        .order_by(VehicleDocument.uploaded_at.desc())
        .all()
    )
    history_rows = (
        db.query(ApprovalHistory)
        .options(joinedload(ApprovalHistory.user), joinedload(ApprovalHistory.actor))
        .order_by(ApprovalHistory.created_at.desc())
        .limit(60)
        .all()
    )

    users_by_depot: Dict[int, User] = {}
    users_by_email: Dict[str, User] = {}
    for u in users:
        if u.managed_depot_id and u.managed_depot_id not in users_by_depot:
            users_by_depot[u.managed_depot_id] = u
        if u.email:
            users_by_email[u.email.lower()] = u

    driver_rows = [_serialize_driver_admin(d) for d in drivers]
    depot_rows = [_serialize_depot_admin(db, dep, users_by_depot, users_by_email) for dep in depots]
    user_rows = [_serialize_user_admin(u) for u in users]
    vehicle_rows = [serialize_vehicle(v, include_cargo=False) for v in vehicles]
    doc_rows = [serialize_document(doc) for doc in docs]
    pending_rows = [r for r in user_rows if r["approval_status"] == "Pending"]

    active_users = sum(1 for u in users if u.is_active and u.approval_status == "Approved")
    revoked_users = sum(1 for u in users if (not u.is_active or u.approval_status in {"Rejected", "Suspended"}) and u.approval_status != "Pending")
    driver_logins = sum(1 for r in driver_rows if r["has_login"])
    depot_logins = sum(1 for r in depot_rows if r["has_login"])
    pending_vehicles = sum(1 for v in vehicle_rows if v["verification_status"] == "Pending")
    verified_vehicles = sum(1 for v in vehicle_rows if v["verification_status"] == "Verified")
    pending_docs = sum(1 for d in doc_rows if d["verification_status"] == "Pending")
    expired_docs = sum(1 for d in doc_rows if d["expiry_status"] == "expired")
    expiring_docs = sum(1 for d in doc_rows if d["expiry_status"] == "expiring_soon")
    total_grants = sum(
        sum(1 for granted in (u.permissions or {}).values() if granted)
        for u in users
        if isinstance(u.permissions, dict)
    )

    return {
        "kpis": {
            "total_users": len(users),
            "pending_approvals": len(pending_rows),
            "active_users": active_users,
            "revoked_users": revoked_users,
            "driver_accounts": driver_logins,
            "total_drivers": len(drivers),
            "depot_accounts": depot_logins,
            "total_depots": len(depots),
            "total_vehicles": len(vehicle_rows),
            "pending_vehicles": pending_vehicles,
            "verified_vehicles": verified_vehicles,
            "pending_documents": pending_docs,
            "expired_documents": expired_docs,
            "expiring_documents": expiring_docs,
            "custom_permission_grants": total_grants,
        },
        "permission_catalog": PERMISSION_CATALOG,
        "roles": [r.name for r in db.query(Role).order_by(Role.id.asc()).all()],
        "pending_requests": pending_rows,
        "drivers": driver_rows,
        "depots": depot_rows,
        "vehicles": vehicle_rows,
        "documents": doc_rows,
        "approval_history": [
            {
                "id": h.id,
                "user_id": h.user_id,
                "user_email": h.user.email if h.user else None,
                "user_name": h.user.full_name if h.user else None,
                "action": h.action,
                "previous_status": h.previous_status,
                "new_status": h.new_status,
                "requested_role": h.requested_role,
                "assigned_role": h.assigned_role,
                "reason": h.reason,
                "actor_email": h.actor.email if h.actor else "System",
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in history_rows
        ],
        "users": user_rows,
    }


@router.post("/requests/{user_id}/approve")
def approve_access_request(
    user_id: int,
    payload: ApprovalActionRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User request not found.")

    target_role_name = payload.role or user.requested_role or "Customer"
    if target_role_name not in APPROVABLE_ROLE_NAMES:
        raise HTTPException(status_code=400, detail=f"Invalid approval role: {target_role_name}")

    prev_status = user.approval_status
    role = _ensure_role(db, target_role_name)
    user.role_id = role.id
    user.approval_status = "Approved"
    user.rejection_reason = None
    user.approved_by_user_id = admin.id
    user.approved_at = utcnow()
    user.is_active = True
    user.permissions = dict(DEFAULT_ROLE_PERMISSIONS.get(target_role_name, {}))

    if target_role_name == "Depot Manager":
        dep_id = payload.managed_depot_id or user.requested_depot_id
        if dep_id:
            dep = db.query(Depot).filter(Depot.id == dep_id).first()
            if dep:
                user.managed_depot_id = dep.id
                if not dep.contact_email:
                    dep.contact_email = user.email

    if target_role_name == "Driver" and not user.driver_profile:
        driver = Driver(
            code=f"DRV-{uuid.uuid4().hex[:4].upper()}",
            user_id=user.id,
            full_name=user.full_name,
            phone=user.phone or "+91-90000-00000",
            license_number=f"PEND-{uuid.uuid4().hex[:6].upper()}",
            experience_years=1,
            status="Available",
        )
        db.add(driver)

    db.add(
        ApprovalHistory(
            user_id=user.id,
            action="Approved",
            previous_status=prev_status,
            new_status="Approved",
            requested_role=user.requested_role,
            assigned_role=target_role_name,
            reason=payload.notes or "Approved by Administrator.",
            acted_by_user_id=admin.id,
        )
    )
    db.add(
        Notification(
            user_id=user.id,
            target_role=target_role_name,
            notif_type="success",
            title=f"Approved: {user.email} as {target_role_name}",
            message=f"Administrator {admin.email} approved your {target_role_name} account. {payload.notes or ''}".strip(),
            entity_type="user",
            entity_id=user.id,
            action_page="driver-portal" if target_role_name == "Driver" else "manager-portal",
        )
    )
    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)


@router.post("/requests/{user_id}/reject")
def reject_access_request(
    user_id: int,
    payload: ApprovalActionRequest | None = None,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot reject your own Administrator account.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User request not found.")
    prev_status = user.approval_status
    reason = (
        (payload.rejection_reason or payload.notes)
        if payload and (payload.rejection_reason or payload.notes)
        else "Declined by Administrator."
    )
    user.approval_status = "Rejected"
    user.rejection_reason = reason
    user.is_active = False
    db.add(
        ApprovalHistory(
            user_id=user.id,
            action="Rejected",
            previous_status=prev_status,
            new_status="Rejected",
            requested_role=user.requested_role,
            assigned_role=user.role.name if user.role else None,
            reason=reason,
            acted_by_user_id=admin.id,
        )
    )
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Rejected: {user.email}",
            message=f"Request for {user.requested_role or 'role'} rejected by {admin.email}. {reason}",
            entity_type="user",
            entity_id=user.id,
            action_page="admin",
        )
    )
    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)


@router.post("/users/{user_id}/suspend")
def suspend_user_access(
    user_id: int,
    payload: ApprovalActionRequest | None = None,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot suspend your own Administrator account.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    prev_status = user.approval_status
    reason = (payload.rejection_reason or payload.notes) if payload else "Suspended by Administrator."
    user.approval_status = "Suspended"
    user.rejection_reason = reason
    user.is_active = False
    db.add(
        ApprovalHistory(
            user_id=user.id,
            action="Suspended",
            previous_status=prev_status,
            new_status="Suspended",
            requested_role=user.requested_role,
            assigned_role=user.role.name if user.role else None,
            reason=reason,
            acted_by_user_id=admin.id,
        )
    )
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Suspended: {user.email}",
            message=f"Administrator {admin.email} suspended this account. {reason}",
            entity_type="user",
            entity_id=user.id,
            action_page="admin",
        )
    )
    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)


@router.put("/vehicles/{vehicle_id}/verify")
def verify_vehicle(
    vehicle_id: int,
    payload: VehicleVerificationUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    v = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if payload.assigned_depot_id is not None:
        dep = db.query(Depot).filter(Depot.id == payload.assigned_depot_id).first()
        if not dep:
            raise HTTPException(status_code=404, detail="Depot not found.")
        v.assigned_depot_id = dep.id

    v.verification_status = payload.verification_status
    v.verification_notes = payload.verification_notes
    v.verified_by_user_id = admin.id
    v.verified_at = utcnow()
    if payload.verification_status == "Verified" and v.status == "Pending Verification":
        v.status = "Available"
    elif payload.verification_status == "Rejected" and v.current_cargo_tons <= 0.01:
        v.status = "Pending Verification"

    if v.driver and v.driver.user_id:
        db.add(
            Notification(
                user_id=v.driver.user_id,
                target_role="Driver",
                notif_type="success" if payload.verification_status == "Verified" else "warning",
                title=f"Vehicle {payload.verification_status}: {v.registration_number}",
                message=payload.verification_notes or f"Verification status updated to {payload.verification_status}.",
                entity_type="vehicle",
                entity_id=v.id,
                related_vehicle_id=v.id,
                action_page="driver-portal",
            )
        )
    db.commit()
    db.refresh(v)
    return serialize_vehicle(v, include_cargo=False)


@router.put("/documents/{doc_id}/verify")
def verify_document(
    doc_id: int,
    payload: DocumentVerificationUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    doc = db.query(VehicleDocument).filter(VehicleDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    doc.verification_status = payload.verification_status
    doc.verification_notes = payload.verification_notes
    doc.verified_by_user_id = admin.id
    doc.verified_at = utcnow()

    reg = doc.vehicle.registration_number if doc.vehicle else f"VEH#{doc.vehicle_id}"
    if doc.driver and doc.driver.user_id:
        db.add(
            Notification(
                user_id=doc.driver.user_id,
                target_role="Driver",
                notif_type="success" if payload.verification_status == "Verified" else "warning",
                title=f"Document {payload.verification_status}: {doc.document_type} ({reg})",
                message=payload.verification_notes or f"Your {doc.document_type} document was marked {payload.verification_status}.",
                entity_type="vehicle_document",
                entity_id=doc.id,
                related_vehicle_id=doc.vehicle_id,
                action_page="driver-portal",
            )
        )
    db.commit()
    db.refresh(doc)
    return serialize_document(doc)


@router.put("/drivers/{driver_id}/account")
def update_driver_account(
    driver_id: int,
    payload: DriverAccountUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    driver = db.query(Driver).filter(Driver.id == driver_id).first()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found.")

    email = payload.email.strip().lower()
    existing_with_email = db.query(User).filter(User.email == email).first()

    if driver.user is not None:
        if existing_with_email and existing_with_email.id != driver.user.id:
            raise HTTPException(status_code=400, detail="Email is already assigned to another account.")
        old_email = driver.user.email
        driver.user.email = email
        if payload.full_name:
            driver.user.full_name = payload.full_name.strip()
            driver.full_name = payload.full_name.strip()
        if payload.new_password:
            driver.user.password_hash = hash_password(payload.new_password)
        if payload.is_active is not None:
            driver.user.is_active = payload.is_active
            if payload.is_active:
                driver.user.approval_status = "Approved"
        if payload.permissions is not None:
            merged = dict(driver.user.permissions or {})
            merged.update({k: bool(v) for k, v in payload.permissions.items()})
            driver.user.permissions = merged
        action_msg = f"Updated driver {driver.code} email ({old_email} → {email})."
    else:
        if existing_with_email:
            raise HTTPException(status_code=400, detail="Email is already assigned to another account.")
        role = _ensure_role(db, "Driver")
        raw_pwd = payload.new_password or secrets.token_urlsafe(12)
        default_perms = dict(DEFAULT_ROLE_PERMISSIONS.get("Driver", {}))
        if payload.permissions:
            default_perms.update({k: bool(v) for k, v in payload.permissions.items()})
        new_user = User(
            email=email,
            full_name=(payload.full_name or driver.full_name).strip(),
            password_hash=hash_password(raw_pwd),
            role_id=role.id,
            phone=driver.phone,
            is_active=True if payload.is_active is None else payload.is_active,
            approval_status="Approved",
            requested_role="Driver",
            permissions=default_perms,
        )
        db.add(new_user)
        db.flush()
        driver.user_id = new_user.id
        action_msg = f"Created login account {email} for driver {driver.code}."

    db.add(
        Notification(
            target_role="Administrator",
            notif_type="info",
            title=f"Driver account updated ({driver.code})",
            message=f"{action_msg} By {admin.email}.",
            entity_type="driver",
            entity_id=driver.id,
        )
    )
    db.commit()
    db.refresh(driver)
    return _serialize_driver_admin(driver)


@router.put("/depots/{depot_id}/account")
def update_depot_account(
    depot_id: int,
    payload: DepotAccountUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    depot = db.query(Depot).filter(Depot.id == depot_id).first()
    if not depot:
        raise HTTPException(status_code=404, detail="Depot not found.")

    email = payload.email.strip().lower()
    depot_user = db.query(User).filter(User.managed_depot_id == depot.id).order_by(User.id.asc()).first()
    existing_with_email = db.query(User).filter(User.email == email).first()

    if depot_user is not None:
        if existing_with_email and existing_with_email.id != depot_user.id:
            raise HTTPException(status_code=400, detail="Email is already assigned to another account.")
        old_email = depot_user.email
        depot_user.email = email
        if payload.full_name:
            depot_user.full_name = payload.full_name.strip()
        if payload.new_password:
            depot_user.password_hash = hash_password(payload.new_password)
        if payload.is_active is not None:
            depot_user.is_active = payload.is_active
            if payload.is_active:
                depot_user.approval_status = "Approved"
        if payload.permissions is not None:
            merged = dict(depot_user.permissions or {})
            merged.update({k: bool(v) for k, v in payload.permissions.items()})
            depot_user.permissions = merged
        action_msg = f"Updated depot {depot.code} email ({old_email} → {email})."
    else:
        if existing_with_email:
            raise HTTPException(status_code=400, detail="Email is already assigned to another account.")
        role = _ensure_role(db, "Depot Manager")
        raw_pwd = payload.new_password or secrets.token_urlsafe(12)
        default_perms = dict(DEFAULT_ROLE_PERMISSIONS.get("Depot Manager", {}))
        if payload.permissions:
            default_perms.update({k: bool(v) for k, v in payload.permissions.items()})
        depot_user = User(
            email=email,
            full_name=(payload.full_name or f"{depot.name} Manager").strip(),
            password_hash=hash_password(raw_pwd),
            role_id=role.id,
            phone=depot.contact_phone,
            is_active=True if payload.is_active is None else payload.is_active,
            approval_status="Approved",
            requested_role="Depot Manager",
            managed_depot_id=depot.id,
            permissions=default_perms,
        )
        db.add(depot_user)
        db.flush()
        action_msg = f"Created depot manager account {email} for {depot.code}."

    depot.contact_email = email
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="info",
            title=f"Depot account updated ({depot.code})",
            message=f"{action_msg} By {admin.email}.",
            entity_type="depot",
            entity_id=depot.id,
        )
    )
    db.commit()
    db.refresh(depot)
    return _serialize_depot_admin(db, depot)


@router.put("/users/{user_id}/permissions")
def update_user_permissions(
    user_id: int,
    payload: UserPermissionsUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if payload.email is not None:
        new_email = payload.email.strip().lower()
        conflict = db.query(User).filter(User.email == new_email, User.id != user.id).first()
        if conflict:
            raise HTTPException(status_code=400, detail="Email is already used by another account.")
        user.email = new_email
        if user.managed_depot_id:
            dep = db.query(Depot).filter(Depot.id == user.managed_depot_id).first()
            if dep:
                dep.contact_email = new_email

    if payload.role is not None:
        if user.id == admin.id and payload.role != "Administrator":
            raise HTTPException(status_code=400, detail="Cannot remove your own Administrator role.")
        role = _ensure_role(db, payload.role)
        user.role_id = role.id

    if payload.is_active is not None:
        if user.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="Cannot revoke your own Administrator account.")
        user.is_active = payload.is_active
        if payload.is_active:
            user.approval_status = "Approved"

    if payload.new_password:
        user.password_hash = hash_password(payload.new_password)

    if payload.permissions is not None:
        valid_keys = {p["key"] for p in PERMISSION_CATALOG}
        merged = dict(user.permissions or {})
        for k, v in payload.permissions.items():
            if k in valid_keys:
                merged[k] = bool(v)
        user.permissions = merged

    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)


@router.post("/users/{user_id}/revoke")
def revoke_user_access(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot revoke your own Administrator account.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_active = False
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Access revoked: {user.email}",
            message=f"Administrator {admin.email} revoked access.",
            entity_type="user",
            entity_id=user.id,
        )
    )
    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)


@router.post("/users/{user_id}/grant")
def grant_user_access(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("Administrator")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_active = True
    user.approval_status = "Approved"
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="success",
            title=f"Access restored: {user.email}",
            message=f"Administrator {admin.email} restored access.",
            entity_type="user",
            entity_id=user.id,
        )
    )
    db.commit()
    db.refresh(user)
    return _serialize_user_admin(user)
