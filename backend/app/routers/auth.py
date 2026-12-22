"""Authentication, role-approval registration & user profile endpoints."""

from __future__ import annotations

import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..auth import (
    DEFAULT_ROLE_PERMISSIONS,
    PERMISSION_CATALOG,
    SELF_APPROVABLE_ROLES,
    create_access_token,
    decode_token,
    get_current_user,
    hash_password,
    normalize_requested_role,
    verify_password,
)
from ..config import get_settings
from ..database import get_db
from ..models import Customer, Depot, Notification, Role, User
from ..schemas import ChangePasswordRequest, RegisterResponse, SupabaseSyncRequest, TokenOut, UserLogin, UserOut, UserRegister

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
optional_bearer = HTTPBearer(auto_error=False)


def _ensure_role(db: Session, name: str, description: str = "") -> Role:
    role = db.query(Role).filter(Role.name == name).first()
    if not role:
        role = Role(name=name, description=description or f"{name} role")
        db.add(role)
        db.flush()
    return role


def _ensure_customer_profile(db: Session, user: User, business_name: str | None = None, address: str | None = None) -> Customer:
    if user.customer_id:
        existing = db.query(Customer).filter(Customer.id == user.customer_id).first()
        if existing:
            return existing
    by_email = db.query(Customer).filter(Customer.contact_email == user.email).first()
    if by_email:
        user.customer_id = by_email.id
        return by_email
    cust = Customer(
        code=f"USR-{uuid.uuid4().hex[:6].upper()}",
        name=user.full_name,
        business_name=(business_name or f"{user.full_name} (Customer)").strip()[:200],
        contact_phone=user.phone,
        contact_email=user.email,
        address=(address or "Pending delivery address").strip(),
        latitude=16.5062,
        longitude=80.6480,
        priority="Medium",
        status="Active",
    )
    db.add(cust)
    db.flush()
    user.customer_id = cust.id
    return cust


def _user_out(user: User) -> UserOut:
    role_name = user.role.name if user.role else "Customer"
    defaults = DEFAULT_ROLE_PERMISSIONS.get(role_name, {})
    stored = user.permissions if isinstance(user.permissions, dict) else {}
    perms = {p["key"]: bool(stored.get(p["key"], defaults.get(p["key"], False))) for p in PERMISSION_CATALOG}
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=role_name,
        phone=user.phone,
        driver_id=user.driver_profile.id if user.driver_profile else None,
        customer_id=user.customer_id,
        managed_depot_id=user.managed_depot_id,
        approval_status=user.approval_status or "Approved",
        requested_role=user.requested_role,
        permissions=perms,
        is_active=user.is_active,
    )


@router.get("/config")
def auth_config():
    s = get_settings()
    return {
        "supabase_auth_enabled": bool(s.SUPABASE_URL),
        "local_demo_auth_enabled": True,
        "signup_roles": [
            {"value": "Customer", "label": "User (Customer)", "requires_approval": False},
            {"value": "Driver", "label": "Driver", "requires_approval": True},
            {"value": "Depot Manager", "label": "Manager (Depot)", "requires_approval": True},
            {"value": "Logistics Manager", "label": "Logistics Manager", "requires_approval": True},
        ],
    }


@router.get("/depots")
def list_signup_depots(db: Session = Depends(get_db)):
    """Public minimal list of active depots so Depot Manager applicants can select one."""
    depots = db.query(Depot).filter(Depot.operating_status == "Active").order_by(Depot.id.asc()).all()
    return [{"id": d.id, "code": d.code, "name": d.name} for d in depots]


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email is already registered.")

    # Security: 'Administrator' can NEVER be requested via public signup;
    # anything other than 'Customer' (User) requires explicit Admin approval.
    requested = normalize_requested_role(payload.role)
    needs_approval = requested not in SELF_APPROVABLE_ROLES

    customer_role = _ensure_role(db, "Customer", "Standard user/customer account")

    depot_id = None
    if needs_approval and requested == "Depot Manager" and payload.requested_depot_id:
        dep = db.query(Depot).filter(Depot.id == payload.requested_depot_id).first()
        if dep:
            depot_id = dep.id

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        # Always start with least-privileged 'Customer' role until Admin approves!
        role_id=customer_role.id,
        phone=payload.phone,
        is_active=not needs_approval,
        approval_status="Pending" if needs_approval else "Approved",
        requested_role=requested,
        requested_depot_id=depot_id,
        permissions=dict(DEFAULT_ROLE_PERMISSIONS.get("Customer", {})),
    )
    db.add(user)
    db.flush()

    if not needs_approval:
        _ensure_customer_profile(db, user, payload.business_name, payload.address)
        db.commit()
        db.refresh(user)
        token = create_access_token(user.id, user.email, customer_role.name)
        return RegisterResponse(
            status="approved",
            message="Customer account created and signed in.",
            access_token=token,
            user=_user_out(user),
        )

    # Notify Administrator for approval
    depot_note = ""
    if depot_id:
        dep = db.query(Depot).filter(Depot.id == depot_id).first()
        if dep:
            depot_note = f" for depot {dep.name} ({dep.code})"
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Approval required: {requested} ({user.full_name})",
            message=f"{email} requested {requested} access{depot_note}. Approve or reject in Admin console.",
            entity_type="user",
            entity_id=user.id,
        )
    )
    db.commit()
    db.refresh(user)
    return RegisterResponse(
        status="pending_approval",
        message=f"Your request for {requested} access has been sent to the Administrator for approval.",
        access_token=None,
        user=_user_out(user),
    )


@router.post("/supabase-request", response_model=RegisterResponse)
def register_supabase_role_request(
    payload: SupabaseSyncRequest,
    credentials: HTTPAuthorizationCredentials | None = Depends(optional_bearer),
    db: Session = Depends(get_db),
):
    """Register role-request intent right after a Supabase Auth signUp().
    Security: verifies the Supabase JWT; never grants elevated roles automatically.
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Supabase token.")
    tok = decode_token(credentials.credentials)
    email = (tok.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Token missing email claim.")

    requested = normalize_requested_role(payload.requested_role)
    needs_approval = requested not in SELF_APPROVABLE_ROLES
    customer_role = _ensure_role(db, "Customer", "Standard user/customer account")

    user = db.query(User).filter(User.email == email).first()
    if user:
        if user.approval_status == "Pending":
            return RegisterResponse(
                status="pending_approval",
                message=f"Your request for {user.requested_role} access is awaiting Administrator approval.",
                user=_user_out(user),
            )
        if user.role and user.role.name == "Customer":
            _ensure_customer_profile(db, user, payload.business_name, payload.address)
            db.commit()
            db.refresh(user)
        return RegisterResponse(
            status="approved",
            message="Account synced.",
            user=_user_out(user),
        )

    depot_id = None
    if needs_approval and requested == "Depot Manager" and payload.requested_depot_id:
        dep = db.query(Depot).filter(Depot.id == payload.requested_depot_id).first()
        if dep:
            depot_id = dep.id

    user_meta = tok.get("user_metadata") or {}
    full_name = (payload.full_name or user_meta.get("full_name") or email.split("@")[0]).strip()[:150]
    phone = payload.phone or user_meta.get("phone")

    user = User(
        email=email,
        full_name=full_name or "User",
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role_id=customer_role.id,
        phone=str(phone)[:40] if phone else None,
        is_active=not needs_approval,
        approval_status="Pending" if needs_approval else "Approved",
        requested_role=requested,
        requested_depot_id=depot_id,
        permissions=dict(DEFAULT_ROLE_PERMISSIONS.get("Customer", {})),
    )
    db.add(user)
    db.flush()

    if not needs_approval:
        _ensure_customer_profile(db, user, payload.business_name, payload.address)
        db.commit()
        db.refresh(user)
        return RegisterResponse(
            status="approved",
            message="Customer account activated.",
            user=_user_out(user),
        )

    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Approval required: {requested} ({user.full_name})",
            message=f"{email} signed up via Supabase requesting {requested} access. Review in Admin console.",
            entity_type="user",
            entity_id=user.id,
        )
    )
    db.commit()
    db.refresh(user)
    return RegisterResponse(
        status="pending_approval",
        message=f"Your request for {requested} access has been sent to the Administrator for approval.",
        user=_user_out(user),
    )


@router.post("/login", response_model=TokenOut)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if user.approval_status == "Pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your request for '{user.requested_role or 'elevated'}' access is pending Administrator approval.",
        )
    if user.approval_status == "Rejected":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your access request was declined by the Administrator.",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account access has been revoked by the Administrator.")
    role_name = user.role.name if user.role else "Customer"
    if role_name == "Customer" and not user.customer_id:
        _ensure_customer_profile(db, user)
        db.commit()
        db.refresh(user)
    token = create_access_token(user.id, user.email, role_name)
    return TokenOut(access_token=token, user=_user_out(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return _user_out(current_user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Allow authenticated users to change their password.
    Administrators can update their password anytime without entering the current password;
    other roles must provide a valid current password.
    """
    role_name = current_user.role.name if current_user.role else "Customer"
    if role_name != "Administrator":
        if not payload.current_password:
            raise HTTPException(status_code=400, detail="Current password is required.")
        if not verify_password(payload.current_password, current_user.password_hash):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
    elif payload.current_password:
        if not verify_password(payload.current_password, current_user.password_hash):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")

    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"status": "ok", "message": "Password updated successfully."}
