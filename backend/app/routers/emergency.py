"""Emergency breakdown detection, candidate ranking, redistribution & re-optimization endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_permission, require_roles
from ..database import get_db
from ..models import Breakdown, User
from ..schemas import (
    BreakdownReport,
    ConfirmTransferRequest,
    RedistributeRequest,
    ReoptimizeRequest,
)
from ..services.emergency_service import (
    confirm_cargo_transfer,
    find_candidates_for_vehicle,
    propose_redistribution,
    reoptimize_after_breakdown,
    report_breakdown,
    serialize_breakdown,
)
from ..ws_manager import ws_manager

router = APIRouter(prefix="/api/emergency", tags=["Emergency Recovery"])


@router.get("/breakdowns")
def list_breakdowns(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager", "Depot Manager", "Driver")),
):
    items = db.query(Breakdown).order_by(Breakdown.reported_at.desc()).limit(50).all()
    return [serialize_breakdown(db, b) for b in items]


@router.post("/breakdown")
async def create_breakdown(
    payload: BreakdownReport,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("report_breakdown")),
):
    src = payload.reported_by_source
    if current_user.role and current_user.role.name == "Driver":
        src = "driver"
    result = report_breakdown(
        db=db,
        vehicle_id=payload.vehicle_id,
        reason=payload.reason,
        severity=payload.severity,
        source=src,
    )
    await ws_manager.broadcast("emergency_alert", result)
    return result


@router.get("/candidates/{vehicle_id}")
def get_candidates(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return find_candidates_for_vehicle(db, vehicle_id)


@router.post("/redistribute")
def generate_redistribution_plan(
    payload: RedistributeRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    return propose_redistribution(db, payload.breakdown_id)


@router.post("/confirm-transfer")
async def confirm_transfer(
    payload: ConfirmTransferRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("approve_transfers")),
):
    transfers_list = [t.model_dump() for t in payload.transfers]
    result = confirm_cargo_transfer(
        db=db,
        breakdown_id=payload.breakdown_id,
        transfers=transfers_list,
        approved_by_user_id=current_user.id,
        notes=payload.notes,
    )
    await ws_manager.broadcast("transfer_confirmed", result)
    return result


@router.post("/reoptimize")
async def reoptimize(
    payload: ReoptimizeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    result = reoptimize_after_breakdown(
        db=db,
        breakdown_id=payload.breakdown_id,
        user_id=current_user.id,
        return_to_depot=payload.return_to_depot,
    )
    await ws_manager.broadcast("route_update", result)
    return result
