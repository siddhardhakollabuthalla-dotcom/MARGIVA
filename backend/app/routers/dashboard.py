"""Dashboard summary & global search endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..auth import require_roles
from ..database import get_db
from ..models import Cargo, Customer, Depot, Driver, User, Vehicle
from ..services.analytics_service import compute_dashboard_summary

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/summary")
def dashboard_summary(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    return compute_dashboard_summary(db)


@router.get("/search")
def global_search(
    q: str = Query(min_length=1, max_length=100),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager")),
):
    term = f"%{q.strip()}%"
    vehicles = db.query(Vehicle).filter(Vehicle.registration_number.ilike(term) | Vehicle.vehicle_type.ilike(term)).limit(6).all()
    depots = db.query(Depot).filter(Depot.name.ilike(term) | Depot.code.ilike(term)).limit(5).all()
    customers = db.query(Customer).filter(Customer.business_name.ilike(term) | Customer.name.ilike(term)).limit(6).all()
    drivers = db.query(Driver).filter(Driver.full_name.ilike(term) | Driver.phone.ilike(term)).limit(5).all()
    cargo = db.query(Cargo).filter(Cargo.goods_name.ilike(term) | Cargo.cargo_code.ilike(term)).limit(6).all()
    return {
        "vehicles": [{"id": v.id, "label": v.registration_number, "sub": f"{v.vehicle_type} • {v.status}"} for v in vehicles],
        "depots": [{"id": d.id, "label": d.name, "sub": d.address} for d in depots],
        "customers": [{"id": c.id, "label": c.business_name, "sub": c.address} for c in customers],
        "drivers": [{"id": d.id, "label": d.full_name, "sub": d.phone} for d in drivers],
        "cargo": [{"id": c.id, "label": f"{c.goods_name} ({c.weight_tons:.1f}t)", "sub": c.delivery_status} for c in cargo],
    }
