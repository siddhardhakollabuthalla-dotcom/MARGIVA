"""Analytics & CSV/Excel-compatible report export endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import User
from ..services.analytics_service import compute_full_analytics, export_analytics_csv

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("")
def get_analytics(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return compute_full_analytics(db)


@router.get("/export/csv")
def export_csv(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    content = export_analytics_csv(db)
    return Response(
        content=content,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="fleetopt_analytics_report.csv"'},
    )
