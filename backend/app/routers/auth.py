"""Authentication & user profile endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG, create_access_token, get_current_user, hash_password, verify_password
from ..config import get_settings
from ..database import get_db
from ..models import Role, User
from ..schemas import TokenOut, UserLogin, UserOut, UserRegister

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _user_out(user: User) -> UserOut:
    role_name = user.role.name if user.role else "Driver"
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
        managed_depot_id=user.managed_depot_id,
        permissions=perms,
        is_active=user.is_active,
    )


@router.get("/config")
def auth_config():
    s = get_settings()
    return {
        "supabase_auth_enabled": bool(s.SUPABASE_URL),
        "local_demo_auth_enabled": True,
    }


@router.post("/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    if db.query(User).filter(User.email == payload.email.lower()).first():
        raise HTTPException(status_code=400, detail="Email is already registered.")
    # Security: self-registration ALWAYS receives the least-privileged 'Driver' role.
    # Administrators can promote roles server-side in public.users or app_metadata.
    role = db.query(Role).filter(Role.name == "Driver").first()
    if not role:
        raise HTTPException(status_code=500, detail="Default Driver role not seeded.")
    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role_id=role.id,
        phone=payload.phone,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email, role.name)
    return TokenOut(access_token=token, user=_user_out(user))


@router.post("/login", response_model=TokenOut)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")
    role_name = user.role.name if user.role else "Driver"
    token = create_access_token(user.id, user.email, role_name)
    return TokenOut(access_token=token, user=_user_out(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return _user_out(current_user)
