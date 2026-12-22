"""Administrator console API: manage driver & depot emails, access, and granular permissions."""

from __future__ import annotations

import secrets
from typing import Dict, List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG, hash_password, require_roles
from ..database import get_db
from ..models import Depot, Driver, Notification, Role, User
from ..schemas import DepotAccountUpdate, DriverAccountUpdate, UserPermissionsUpdate

router = APIRouter(prefix="/api/admin", tags=["Admin Console"])


def _effective_permissions(user: User | None, role_name: str) -> Dict[str, bool]:
    defaults = dict(DEFAULT_ROLE_PERMISSIONS.get(role_name, {}))
    stored = (user.permissions if user and isinstance(user.permissions, dict) else {})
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
        "driver_status": d.status,
        "assigned_vehicle_reg": veh.registration_number if veh else None,
        "user_id": u.id if u else None,
        "email": u.email if u else None,
        "role": role_name,
        "is_active": bool(u.is_active) if u else False,
        "has_login": u is not None,
        "permissions": _effective_permissions(u, role_name),
    }


def _serialize_depot_admin(db: Session, dep: Depot) -> Dict:
    u = db.query(User).filter(User.managed_depot_id == dep.id).order_by(User.id.asc()).first()
    if not u and dep.contact_email:
        u = db.query(User).filter(User.email == dep.contact_email.lower()).first()
    role_name = u.role.name if (u and u.role) else "Depot Manager"
    return {
        "depot_id": dep.id,
        "code": dep.code,
        "name": dep.name,
        "address": dep.address,
        "operating_status": dep.operating_status,
        "assigned_trucks_count": len(dep.vehicles),
        "user_id": u.id if u else None,
        "email": (u.email if u else dep.contact_email),
        "contact_email": dep.contact_email,
        "role": role_name,
        "is_active": bool(u.is_active) if u else False,
        "has_login": u is not None,
        "permissions": _effective_permissions(u, role_name),
    }


def _serialize_user_admin(u: User) -> Dict:
    role_name = u.role.name if u.role else "Driver"
    return {
        "id": u.id,
        "email": u.email,
        "full_name": u.full_name,
        "role": role_name,
        "is_active": u.is_active,
        "driver_id": u.driver_profile.id if u.driver_profile else None,
        "managed_depot_id": u.managed_depot_id,
        "managed_depot_name": u.managed_depot.name if u.managed_depot else None,
        "permissions": _effective_permissions(u, role_name),
    }


@router.get("/overview")
def admin_overview(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator")),
):
    users = db.query(User).order_by(User.id.asc()).all()
    drivers = db.query(Driver).order_by(Driver.id.asc()).all()
    depots = db.query(Depot).order_by(Depot.id.asc()).all()

    driver_rows = [_serialize_driver_admin(d) for d in drivers]
    depot_rows = [_serialize_depot_admin(db, dep) for dep in depots]
    user_rows = [_serialize_user_admin(u) for u in users]

    active_users = sum(1 for u in users if u.is_active)
    revoked_users = sum(1 for u in users if not u.is_active)
    driver_logins = sum(1 for r in driver_rows if r["has_login"])
    depot_logins = sum(1 for r in depot_rows if r["has_login"])
    total_grants = sum(
        sum(1 for granted in (u.permissions or {}).values() if granted) for u in users if isinstance(u.permissions, dict)
    )

    return {
        "kpis": {
            "total_users": len(users),
            "active_users": active_users,
            "revoked_users": revoked_users,
            "driver_accounts": driver_logins,
            "total_drivers": len(drivers),
            "depot_accounts": depot_logins,
            "total_depots": len(depots),
            "custom_permission_grants": total_grants,
        },
        "permission_catalog": PERMISSION_CATALOG,
        "roles": [r.name for r in db.query(Role).order_by(Role.id.asc()).all()],
        "drivers": driver_rows,
        "depots": depot_rows,
        "users": user_rows,
    }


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
