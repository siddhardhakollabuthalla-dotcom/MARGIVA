"""Authentication (Supabase Auth JWKS + local bcrypt/JWT fallback) and RBAC."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

import bcrypt
import httpx
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import Customer, Depot, Notification, Role, User

settings = get_settings()
bearer_scheme = HTTPBearer(auto_error=False)

PERMISSION_CATALOG = [
    {"key": "view_routes", "label": "View routes", "scope": "driver"},
    {"key": "update_delivery_status", "label": "Update deliveries", "scope": "driver"},
    {"key": "share_gps", "label": "Share GPS", "scope": "driver"},
    {"key": "report_breakdown", "label": "Report breakdown", "scope": "driver"},
    {"key": "view_cargo", "label": "View cargo", "scope": "both"},
    {"key": "manage_inventory", "label": "Manage inventory", "scope": "depot"},
    {"key": "assign_vehicles", "label": "Assign vehicles", "scope": "depot"},
    {"key": "run_optimization", "label": "Run optimization", "scope": "depot"},
    {"key": "approve_transfers", "label": "Approve transfers", "scope": "depot"},
    {"key": "manage_orders", "label": "Manage orders", "scope": "depot"},
    {"key": "view_analytics", "label": "View reports", "scope": "depot"},
]

DEFAULT_ROLE_PERMISSIONS = {
    "Administrator": {p["key"]: True for p in PERMISSION_CATALOG},
    "Logistics Manager": {p["key"]: True for p in PERMISSION_CATALOG},
    "Depot Manager": {
        "view_routes": True,
        "update_delivery_status": True,
        "share_gps": False,
        "report_breakdown": True,
        "view_cargo": True,
        "manage_inventory": True,
        "assign_vehicles": True,
        "run_optimization": True,
        "approve_transfers": True,
        "manage_orders": True,
        "view_analytics": True,
    },
    "Driver": {
        "view_routes": True,
        "update_delivery_status": True,
        "share_gps": True,
        "report_breakdown": True,
        "view_cargo": True,
        "manage_inventory": False,
        "assign_vehicles": False,
        "run_optimization": False,
        "approve_transfers": False,
        "manage_orders": False,
        "view_analytics": False,
    },
    "Customer": {
        "view_routes": False,
        "update_delivery_status": False,
        "share_gps": False,
        "report_breakdown": False,
        "view_cargo": False,
        "manage_inventory": False,
        "assign_vehicles": False,
        "run_optimization": False,
        "approve_transfers": False,
        "manage_orders": False,
        "view_analytics": False,
    },
}


SELF_APPROVABLE_ROLES = {"Customer"}
APPROVAL_REQUIRED_ROLES = {"Driver", "Depot Manager", "Logistics Manager"}


def normalize_requested_role(raw_role: Optional[str]) -> str:
    """Map UI aliases ('User', 'Manager', etc.) to canonical DB role names.
    Security: NEVER allows requesting 'Administrator' via public signup.
    """
    val = (raw_role or "Customer").strip().lower()
    if val in {"customer", "user", "client"}:
        return "Customer"
    if val in {"driver"}:
        return "Driver"
    if val in {"depot manager", "manager (depot)", "depot", "manager"}:
        return "Depot Manager"
    if val in {"logistics manager", "logistics"}:
        return "Logistics Manager"
    # Unknown or 'Administrator' attempt -> treat safely as Customer (no escalation)
    return "Customer"


def user_has_permission(user: User, perm_key: str) -> bool:
    role_name = user.role.name if user.role else "Driver"
    if role_name == "Administrator":
        return True
    if not user.is_active:
        return False
    stored = user.permissions if isinstance(user.permissions, dict) else {}
    if perm_key in stored:
        return bool(stored[perm_key])
    return bool(DEFAULT_ROLE_PERMISSIONS.get(role_name, {}).get(perm_key, False))


def require_permission(perm_key: str) -> Callable:
    def _checker(current_user: User = Depends(get_current_user)) -> User:
        if not user_has_permission(current_user, perm_key):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission '{perm_key}' has been revoked for your account.",
            )
        return current_user

    return _checker

_jwks_client: Optional[PyJWKClient] = None
_jwks_url_cached: Optional[str] = None


def _get_jwks_client() -> Optional[PyJWKClient]:
    global _jwks_client, _jwks_url_cached
    base = settings.SUPABASE_URL.rstrip("/")
    if not base:
        return None
    jwks_url = f"{base}/auth/v1/.well-known/jwks.json"
    if _jwks_client is None or _jwks_url_cached != jwks_url:
        _jwks_client = PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
        _jwks_url_cached = jwks_url
    return _jwks_client


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


def create_access_token(
    user_id: int,
    email: str,
    role_name: str,
    expires_minutes: Optional[int] = None,
) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    payload = {
        "sub": str(user_id),
        "email": email,
        "role": role_name,
        "iss": "fleetopt-local",
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def _is_supabase_token(token: str) -> bool:
    """Peek issuer claim (unverified) to route token to Supabase vs local verifier."""
    base = settings.SUPABASE_URL.rstrip("/")
    if not base:
        return False
    try:
        unverified = jwt.decode(token, options={"verify_signature": False})
        iss = str(unverified.get("iss") or "")
        return iss.startswith(base)
    except Exception:
        return False


def _verify_supabase_token(token: str) -> dict:
    """
    Verify a Supabase Auth access token using:
    1. Asymmetric JWKS (ES256 / RS256) from /auth/v1/.well-known/jwks.json
    2. Legacy HS256 SUPABASE_JWT_SECRET (if configured)
    3. Direct /auth/v1/user lookup with publishable key fallback

    Security: never reads authorization roles from user_metadata.
    """
    base = settings.SUPABASE_URL.rstrip("/")
    expected_iss = f"{base}/auth/v1"

    # 1. Try asymmetric JWKS verification (Supabase modern signing keys)
    jwks_client = _get_jwks_client()
    if jwks_client is not None:
        try:
            header = jwt.get_unverified_header(token)
            alg = header.get("alg", "")
            if alg in {"ES256", "RS256"}:
                signing_key = jwks_client.get_signing_key_from_jwt(token)
                payload = jwt.decode(
                    token,
                    signing_key.key,
                    algorithms=[alg],
                    audience="authenticated",
                    issuer=expected_iss,
                )
                return {
                    "auth_provider": "supabase",
                    "sub": payload.get("sub"),
                    "email": payload.get("email"),
                    "app_metadata": payload.get("app_metadata") or {},
                    "user_metadata": payload.get("user_metadata") or {},
                }
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Supabase session expired.")
        except Exception:
            pass

    # 2. Try legacy HS256 JWT secret if configured
    if settings.SUPABASE_JWT_SECRET:
        try:
            payload = jwt.decode(
                token,
                settings.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=expected_iss,
            )
            return {
                "auth_provider": "supabase",
                "sub": payload.get("sub"),
                "email": payload.get("email"),
                "app_metadata": payload.get("app_metadata") or {},
                "user_metadata": payload.get("user_metadata") or {},
            }
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Supabase session expired.")
        except jwt.InvalidTokenError:
            pass

    # 3. Fallback: verify token live with Supabase Auth /auth/v1/user
    if settings.SUPABASE_PUBLISHABLE_KEY:
        try:
            with httpx.Client(timeout=5.0) as client:
                resp = client.get(
                    f"{base}/auth/v1/user",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "apikey": settings.SUPABASE_PUBLISHABLE_KEY,
                    },
                )
            if resp.status_code == 200:
                u = resp.json()
                return {
                    "auth_provider": "supabase",
                    "sub": u.get("id"),
                    "email": u.get("email"),
                    "app_metadata": u.get("app_metadata") or {},
                    "user_metadata": u.get("user_metadata") or {},
                }
        except Exception:
            pass

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or unverifiable Supabase authentication token.",
    )


def decode_token(token: str) -> dict:
    """Verify either a Supabase Auth JWT or a local FastAPI demo JWT."""
    if _is_supabase_token(token):
        return _verify_supabase_token(token)
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        payload["auth_provider"] = "local"
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.")


def _ensure_customer_row(db: Session, user: User) -> None:
    if user.customer_id:
        return
    existing = db.query(Customer).filter(Customer.contact_email == user.email).first()
    if existing:
        user.customer_id = existing.id
        db.commit()
        db.refresh(user)
        return
    cust = Customer(
        code=f"USR-{uuid.uuid4().hex[:6].upper()}",
        name=user.full_name,
        business_name=f"{user.full_name} (Customer)"[:200],
        contact_phone=user.phone,
        contact_email=user.email,
        address="Pending delivery address",
        latitude=16.5062,
        longitude=80.6480,
        priority="Medium",
        status="Active",
    )
    db.add(cust)
    db.flush()
    user.customer_id = cust.id
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        refreshed = db.query(User).filter(User.id == user.id).first()
        if refreshed:
            user.customer_id = refreshed.customer_id


def _provision_or_fetch_supabase_user(db: Session, payload: dict) -> User:
    """
    Map a verified Supabase Auth user to an authoritative public.users row.
    Security: ignores user_metadata for role selection; only trusts DB role or
    server-controlled app_metadata.role (defaulting new accounts to 'Customer').
    Blocks any user whose approval_status is 'Pending' or 'Rejected'.
    Handles concurrent first-login requests safely (IntegrityError rollback & re-fetch).
    """
    email = (payload.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Supabase token missing email claim.",
        )

    def _check_access(u: User) -> User:
        if u.approval_status == "Pending":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Your request for '{u.requested_role or 'elevated'}' access is pending Administrator approval.",
            )
        if u.approval_status == "Rejected":
            reason = f" Reason: {u.rejection_reason}" if u.rejection_reason else ""
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Your access request was declined by the Administrator.{reason}",
            )
        if u.approval_status == "Suspended":
            reason = f" Reason: {u.rejection_reason}" if u.rejection_reason else ""
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Your account has been suspended by the Administrator.{reason}",
            )
        if not u.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")
        if u.role and u.role.name == "Customer" and not u.customer_id:
            _ensure_customer_row(db, u)
        return u

    user = db.query(User).filter(User.email == email).first()
    if user:
        return _check_access(user)

    # Provision least-privileged 'Customer' role unless server-side app_metadata explicitly assigns one
    app_meta = payload.get("app_metadata") or {}
    requested_role = app_meta.get("role")
    role = None
    if isinstance(requested_role, str) and requested_role.strip():
        role = db.query(Role).filter(Role.name.ilike(requested_role.strip())).first()
    if not role:
        role = db.query(Role).filter(Role.name == "Customer").first()
    if not role:
        role = Role(name="Customer", description="Standard customer/user account")
        db.add(role)
        db.flush()

    user_meta = payload.get("user_metadata") or {}
    full_name = str(user_meta.get("full_name") or email.split("@")[0]).strip()[:150]
    phone = user_meta.get("phone")

    # Determine untrusted signup role *intent* from user_metadata.
    # SECURITY: Never grant elevated roles automatically!
    # Any requested role other than 'Customer' (User) starts locked as 'Pending'
    # with least-privileged 'Customer' role until an Administrator approves it.
    app_meta_role = app_meta.get("role")
    if isinstance(app_meta_role, str) and app_meta_role.strip():
        needs_approval = False
        intent_role = role.name
        depot_id = None
    else:
        intent_role = normalize_requested_role(user_meta.get("requested_role"))
        needs_approval = intent_role not in SELF_APPROVABLE_ROLES
        depot_id = None
        raw_dep = user_meta.get("requested_depot_id")
        if needs_approval and intent_role == "Depot Manager" and raw_dep:
            try:
                dep = db.query(Depot).filter(Depot.id == int(raw_dep)).first()
                if dep:
                    depot_id = dep.id
            except (TypeError, ValueError):
                depot_id = None

    # Non-usable random password hash so Supabase-managed accounts cannot log in via local password route
    user = User(
        email=email,
        full_name=full_name or "Customer",
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role_id=role.id,
        phone=str(phone)[:40] if phone else None,
        is_active=not needs_approval,
        approval_status="Pending" if needs_approval else "Approved",
        requested_role=intent_role,
        requested_depot_id=depot_id,
        permissions=dict(DEFAULT_ROLE_PERMISSIONS.get(role.name, {})),
    )
    db.add(user)
    try:
        db.flush()
        if needs_approval:
            db.add(
                Notification(
                    target_role="Administrator",
                    notif_type="warning",
                    title=f"Approval required: {intent_role} ({user.full_name})",
                    message=f"{email} signed up requesting {intent_role} access. Review in Admin console.",
                    entity_type="user",
                    entity_id=user.id,
                )
            )
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        user = db.query(User).filter(User.email == email).first()
        if not user:
            raise HTTPException(status_code=500, detail="Could not provision user account.")
    return _check_access(user)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(credentials.credentials)

    if payload.get("auth_provider") == "supabase":
        return _provision_or_fetch_supabase_user(db, payload)

    user_id = int(payload.get("sub", 0))
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive.")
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
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive.")
    return user


def require_roles(*allowed_roles: str) -> Callable:
    """Dependency factory enforcing RBAC role membership."""
    allowed = {r.lower() for r in allowed_roles}

    def _checker(current_user: User = Depends(get_current_user)) -> User:
        role_name = (current_user.role.name if current_user.role else "").lower()
        if role_name not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied. Required role: {', '.join(allowed_roles)}.",
            )
        return current_user

    return _checker
