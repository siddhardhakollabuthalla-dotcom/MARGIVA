"""Simulation mode & GPS engine controls."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import User
from ..schemas import SimulationConfigUpdate
from ..seed import seed_database
from ..simulator import gps_simulator
from ..ws_manager import ws_manager

router = APIRouter(prefix="/api/simulation", tags=["Simulation"])


@router.get("/status")
def get_simulation_status(_: User = Depends(get_current_user)):
    return {
        "enabled": gps_simulator.enabled,
        "tick_seconds": gps_simulator.tick_seconds,
        "speed_multiplier": gps_simulator.speed_multiplier,
        "active_ws_clients": ws_manager.active_count,
        "gps_mode": "simulated",
    }


@router.put("/config")
def update_simulation_config(
    payload: SimulationConfigUpdate,
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    if payload.enabled is not None:
        gps_simulator.enabled = payload.enabled
    if payload.speed_multiplier is not None:
        gps_simulator.speed_multiplier = payload.speed_multiplier
    if payload.tick_seconds is not None:
        gps_simulator.tick_seconds = payload.tick_seconds
    return {
        "enabled": gps_simulator.enabled,
        "tick_seconds": gps_simulator.tick_seconds,
        "speed_multiplier": gps_simulator.speed_multiplier,
    }


@router.post("/step")
async def step_simulation(_: User = Depends(get_current_user)):
    updates = gps_simulator.step_once()
    if updates:
        await ws_manager.broadcast("location_update", {"vehicles": updates, "simulated": True})
    return {"updated_count": len(updates), "vehicles": updates}


@router.post("/reset")
async def reset_simulation(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    result = seed_database(db, force_reset=True, include_demo=False)
    await ws_manager.broadcast("simulation_reset", result)
    return {"reset": True, **result}
