"""FastAPI application entrypoint for Smart Multi-Depot VRP & Dynamic Fleet Recovery."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .auth import decode_token
from .config import get_settings
from .database import Base, SessionLocal, engine
from .routers import (
    admin,
    analytics,
    auth,
    customers,
    dashboard,
    deliveries,
    depots,
    drivers,
    emergency,
    goods_cargo,
    notifications,
    optimization,
    simulation,
    tracking,
    vehicles,
)
from .seed import seed_database
from .simulator import gps_simulator
from .ws_manager import ws_manager

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Ensure schema exists & seed realistic corridor demo data on first boot
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db, force_reset=False)
    finally:
        db.close()

    if settings.GPS_SIMULATION_ENABLED:
        gps_simulator.start()
    try:
        yield
    finally:
        await gps_simulator.stop()


app = FastAPI(
    title="MARGVIA — Smart Multi-Depot Vehicle Routing & Dynamic Fleet Recovery API",
    version="1.0.0",
    description=(
        "MD-CVRP Optimization, Live Fleet Tracking, Emergency Breakdown Detection, "
        "Cargo Redistribution, and Dynamic Route Re-Optimization Platform."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register all REST API routers
for router_mod in (
    admin,
    auth,
    dashboard,
    depots,
    vehicles,
    drivers,
    customers,
    goods_cargo,
    deliveries,
    optimization,
    tracking,
    emergency,
    analytics,
    notifications,
    simulation,
):
    app.include_router(router_mod.router)


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "service": "MARGVIA — Smart MD-CVRP & Dynamic Fleet Recovery",
        "database_mode": "postgresql" if settings.DATABASE_URL.startswith("postgres") else "sqlite-fallback",
        "gps_mode": "simulated",
        "ws_clients": ws_manager.active_count,
    }


@app.websocket("/ws/fleet")
async def fleet_websocket(websocket: WebSocket, token: str = Query(default="")):
    """Authenticated WebSocket channel for real-time GPS, alerts, transfers & route updates."""
    if not token:
        await websocket.close(code=1008, reason="Missing JWT token")
        return
    try:
        payload = decode_token(token)
    except Exception:
        await websocket.close(code=1008, reason="Invalid or expired JWT token")
        return

    await ws_manager.connect(websocket, payload)
    try:
        await websocket.send_json(
            {"event": "connected", "data": {"user": payload.get("email"), "role": payload.get("role")}}
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "pong", "data": {}})
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)
