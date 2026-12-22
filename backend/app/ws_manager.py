"""WebSocket connection manager with JWT authentication & live event broadcasts."""

from __future__ import annotations

import asyncio
from typing import Dict, List, Optional

from fastapi import WebSocket


class ConnectionManager:
    """Tracks connected WebSocket clients and broadcasts fleet/emergency events."""

    def __init__(self) -> None:
        self._connections: Dict[WebSocket, dict] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, user_info: dict) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections[websocket] = user_info

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.pop(websocket, None)

    async def broadcast(self, event_type: str, data: dict, target_roles: Optional[List[str]] = None) -> None:
        message = {"event": event_type, "data": data}
        allowed = {r.lower() for r in target_roles} if target_roles else None
        dead: List[WebSocket] = []

        async with self._lock:
            items = list(self._connections.items())

        for ws, info in items:
            if allowed and (info.get("role", "").lower() not in allowed):
                continue
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                for ws in dead:
                    self._connections.pop(ws, None)

    @property
    def active_count(self) -> int:
        return len(self._connections)


ws_manager = ConnectionManager()
