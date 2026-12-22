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
from ..models import ApprovalHistory, AuditLog, Customer, Depot, Driver, Notification, Role, User, Vehicle, utcnow
from ..schemas import (
    ChangePasswordRequest,
    RegisterResponse,
    SupabaseSyncRequest,
    TokenOut,
    UserLogin,
    UserOut,
    UserRegister,
)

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


def _attach_driver_and_vehicle(
    db: Session,
    user: User,
    payload_phone: str | None,
    license_number: str | None,
    license_expiry_date,
    experience_years: int | None,
    emergency_contact: str | None,
    vehicle_data,
) -> Vehicle | None:
    """Create linked Driver profile and optional Vehicle (verification_status='Pending') during signup."""
    lic = (license_number or f"PEND-{uuid.uuid4().hex[:6].upper()}").strip().upper()
    if license_number:
        dup_lic = db.query(Driver).filter(Driver.license_number == lic).first()
        if dup_lic and dup_lic.user_id != user.id:
            raise HTTPException(status_code=400, detail="This driving licence number is already registered.")

    driver = user.driver_profile
    if not driver:
        driver = Driver(
            code=f"DRV-{uuid.uuid4().hex[:5].upper()}",
            user_id=user.id,
            full_name=user.full_name,
            phone=payload_phone or user.phone or "Not provided",
            license_number=lic,
            license_expiry_date=license_expiry_date,
            experience_years=experience_years if experience_years is not None else 1,
            emergency_contact=emergency_contact,
            status="Available",
        )
        db.add(driver)
        db.flush()

    if not vehicle_data:
        return None

    reg = vehicle_data.registration_number.strip().upper()
    dup_veh = db.query(Vehicle).filter(Vehicle.registration_number == reg).first()
    if dup_veh:
        raise HTTPException(status_code=400, detail="This vehicle registration number is already registered.")

    veh = Vehicle(
        code=f"VEH-{uuid.uuid4().hex[:6].upper()}",
        registration_number=reg,
        vehicle_type=vehicle_data.vehicle_type,
        manufacturer=vehicle_data.manufacturer,
        model=vehicle_data.model,
        manufacturing_year=vehicle_data.manufacturing_year,
        max_capacity_tons=float(vehicle_data.max_capacity_tons),
        current_cargo_tons=0.0,
        num_axles=vehicle_data.num_axles,
        length_m=vehicle_data.length_m,
        width_m=vehicle_data.width_m,
        height_m=vehicle_data.height_m,
        ownership_type=vehicle_data.ownership_type or "Owned",
        verification_status="Pending",
        assigned_driver_id=driver.id,
        assigned_depot_id=None,
        latitude=16.5062,
        longitude=80.6480,
        status="Pending Verification",
    )
    db.add(veh)
    db.flush()
    return veh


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
        full_addr = ", ".join(p for p in (payload.address, payload.city, payload.state) if p) or None
        _ensure_customer_profile(db, user, payload.business_name, full_addr)
        db.add(
            ApprovalHistory(
                user_id=user.id,
                action="Registered",
                previous_status=None,
                new_status="Approved",
                requested_role="Customer",
                assigned_role="Customer",
                reason="Customer self-registration (no approval required).",
            )
        )
        db.add(
            AuditLog(
                user_id=user.id,
                user_email=user.email,
                user_role="Customer",
                action="REGISTER",
                entity_type="user",
                entity_id=user.id,
                details="Customer registered account.",
            )
        )
        db.commit()
        db.refresh(user)
        token = create_access_token(user.id, user.email, customer_role.name)
        return RegisterResponse(
            status="approved",
            message="Customer account created and signed in.",
            access_token=token,
            user=_user_out(user),
        )

    veh = None
    if requested == "Driver":
        veh = _attach_driver_and_vehicle(
            db,
            user,
            payload.phone,
            payload.license_number,
            payload.license_expiry_date,
            payload.experience_years,
            payload.emergency_contact,
            payload.vehicle,
        )

    # Record audit history & rich Administrator notification
    depot_note = ""
    if depot_id:
        dep = db.query(Depot).filter(Depot.id == depot_id).first()
        if dep:
            depot_note = f" | Depot: {dep.name} ({dep.code})"
    veh_note = ""
    if veh:
        veh_note = f" | Vehicle: {veh.registration_number} ({veh.vehicle_type}, {veh.max_capacity_tons} MT)"
    reg_time = utcnow().strftime("%Y-%m-%d %H:%M UTC")
    db.add(
        ApprovalHistory(
            user_id=user.id,
            action="Registered",
            previous_status=None,
            new_status="Pending",
            requested_role=requested,
            assigned_role="Customer",
            reason=f"Submitted {requested} registration on {reg_time}{veh_note}{depot_note}.",
        )
    )
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Approval required: {requested} — {user.full_name}",
            message=(
                f"Applicant: {user.full_name} | Email: {email} | Phone: {payload.phone or '—'} | "
                f"Role: {requested} | Registered: {reg_time}{depot_note}{veh_note}."
            ),
            entity_type="user",
            entity_id=user.id,
            related_vehicle_id=veh.id if veh else None,
            action_page="admin",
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
        db.add(
            ApprovalHistory(
                user_id=user.id,
                action="Registered",
                previous_status=None,
                new_status="Approved",
                requested_role="Customer",
                assigned_role="Customer",
                reason="Customer self-registration via Supabase Auth.",
            )
        )
        db.commit()
        db.refresh(user)
        return RegisterResponse(
            status="approved",
            message="Customer account activated.",
            user=_user_out(user),
        )

    veh = None
    if requested == "Driver":
        veh = _attach_driver_and_vehicle(
            db,
            user,
            str(phone)[:40] if phone else None,
            payload.license_number,
            payload.license_expiry_date,
            payload.experience_years,
            payload.emergency_contact,
            payload.vehicle,
        )
    reg_time = utcnow().strftime("%Y-%m-%d %H:%M UTC")
    veh_note = (
        f" | Vehicle: {veh.registration_number} ({veh.vehicle_type}, {veh.max_capacity_tons} MT)"
        if veh
        else ""
    )
    db.add(
        ApprovalHistory(
            user_id=user.id,
            action="Registered",
            previous_status=None,
            new_status="Pending",
            requested_role=requested,
            assigned_role="Customer",
            reason=f"Submitted {requested} registration via Supabase on {reg_time}{veh_note}.",
        )
    )
    db.add(
        Notification(
            target_role="Administrator",
            notif_type="warning",
            title=f"Approval required: {requested} — {user.full_name}",
            message=(
                f"Applicant: {user.full_name} | Email: {email} | Phone: {phone or '—'} | "
                f"Role: {requested} | Registered: {reg_time}{veh_note}."
            ),
            entity_type="user",
            entity_id=user.id,
            related_vehicle_id=veh.id if veh else None,
            action_page="admin",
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
    ident = (payload.identifier or payload.email or "").strip()
    if not ident:
        raise HTTPException(status_code=400, detail="Please enter your email address or registered phone number.")

    user = db.query(User).filter(User.email == ident.lower()).first()
    if not user:
        norm_phone = ident.replace(" ", "").replace("-", "")
        candidates = db.query(User).filter(User.phone.isnot(None)).all()
        user = next(
            (u for u in candidates if (u.phone or "").replace(" ", "").replace("-", "") == norm_phone),
            None,
        )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No account found with this email or phone number. Please check your details or register.",
        )
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password. Please try again.",
        )
    if user.approval_status == "Pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your request for '{user.requested_role or 'elevated'}' access is pending Administrator approval.",
        )
    if user.approval_status == "Rejected":
        reason = f" Reason: {user.rejection_reason}" if user.rejection_reason else ""
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your access request was declined by the Administrator.{reason}",
        )
    if user.approval_status == "Suspended":
        reason = f" Reason: {user.rejection_reason}" if user.rejection_reason else ""
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your account has been suspended by the Administrator.{reason}",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account access has been revoked by the Administrator.")
    role_name = user.role.name if user.role else "Customer"
    if role_name == "Customer" and not user.customer_id:
        _ensure_customer_profile(db, user)
    db.add(
        AuditLog(
            user_id=user.id,
            user_email=user.email,
            user_role=role_name,
            action="LOGIN",
            entity_type="user",
            entity_id=user.id,
            details="User signed in.",
        )
    )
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
