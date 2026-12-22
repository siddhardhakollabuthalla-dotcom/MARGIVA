"""FastAPI application entrypoint for Smart Multi-Depot VRP & Dynamic Fleet Recovery."""

from __future__ import annotations

import logging
import os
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
    documents,
    drivers,
    emergency,
    goods_cargo,
    notifications,
    optimization,
    portal,
    simulation,
    tracking,
    vehicles,
)
from .seed import seed_database
from .simulator import gps_simulator
from .ws_manager import ws_manager

settings = get_settings()
logger = logging.getLogger("margvia")
IS_SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
_startup_error: str | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _startup_error
    # On serverless (Vercel), schema migrations are already applied in PostgreSQL;
    # skipping create_all/seed removes seconds of cross-region round-trips on every cold start.
    run_startup_init = os.getenv("RUN_STARTUP_DB_INIT", "0" if IS_SERVERLESS else "1") == "1"
    if run_startup_init:
        try:
            Base.metadata.create_all(bind=engine)
            db = SessionLocal()
            try:
                seed_database(db, force_reset=False, include_demo=False)
            finally:
                db.close()
            _startup_error = None
        except Exception as exc:
            _startup_error = str(exc)
            logger.exception("Startup DB init warning: %s", exc)
    else:
        _startup_error = None

    if settings.GPS_SIMULATION_ENABLED and not IS_SERVERLESS:
        gps_simulator.start()
    try:
        yield
    finally:
        if not IS_SERVERLESS:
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
    allow_origin_regex=r"^https?://((localhost|127\.0\.0\.1)(:\d+)?|[a-zA-Z0-9-]+\.(ngrok-free\.app|ngrok-free\.dev|ngrok\.app|ngrok\.io|vercel\.app))$",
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
    documents,
    vehicles,
    drivers,
    customers,
    goods_cargo,
    deliveries,
    optimization,
    portal,
    tracking,
    emergency,
    analytics,
    notifications,
    simulation,
):
    app.include_router(router_mod.router)


@app.get("/", tags=["Health"])
def root():
    return {
        "service": "MARGVIA API",
        "status": "ok" if not _startup_error else "degraded",
        "health": "/api/health",
        "docs": "/docs",
    }


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "ok" if not _startup_error else "degraded",
        "service": "MARGVIA — Smart MD-CVRP & Dynamic Fleet Recovery",
        "database_mode": "postgresql" if settings.DATABASE_URL.startswith("postgres") else "sqlite-fallback",
        "serverless": IS_SERVERLESS,
        "gps_mode": "simulated",
        "ws_clients": ws_manager.active_count,
        "startup_error": _startup_error,
    }


@app.websocket("/ws/fleet")
async def fleet_websocket(websocket: WebSocket, token: str = Query(default="")):
    """Authenticated WebSocket channel for real-time GPS, alerts, transfers & route updates."""
    if not token:
        await websocket.close(code=1008, reason="Missing JWT token")
        return
    db = SessionLocal()
    try:
        payload = decode_token(token)
        # Resolve authoritative DB user status & role (blocks Pending/Rejected/Revoked users)
        from .models import User as DbUser
        email = (payload.get("email") or "").strip().lower()
        if payload.get("auth_provider") == "supabase":
            user = db.query(DbUser).filter(DbUser.email == email).first()
        else:
            user = db.query(DbUser).filter(DbUser.id == int(payload.get("sub", 0))).first()
        if not user or not user.is_active or (user.approval_status or "Approved") != "Approved":
            await websocket.close(code=1008, reason="Account inactive or pending approval")
            return
        role_name = user.role.name if user.role else "Customer"
        if role_name == "Customer":
            await websocket.close(code=1008, reason="Internal fleet stream restricted")
            return
        ws_identity = {"email": user.email, "role": role_name, "user_id": user.id}
    except Exception:
        await websocket.close(code=1008, reason="Invalid or expired JWT token")
        return
    finally:
        db.close()

    await ws_manager.connect(websocket, ws_identity)
    try:
        await websocket.send_json(
            {"event": "connected", "data": {"user": ws_identity["email"], "role": ws_identity["role"]}}
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "pong", "data": {}})
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)
