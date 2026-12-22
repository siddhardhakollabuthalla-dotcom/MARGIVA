"""Background simulated GPS movement engine advancing active trucks along road polylines."""

from __future__ import annotations

import asyncio
import math
from typing import Dict, List

from .config import get_settings
from .database import SessionLocal
from .models import Route, Vehicle, VehicleLocation
from .ws_manager import ws_manager


def _bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dlon = math.radians(lon2 - lon1)
    y = math.sin(dlon) * math.cos(math.radians(lat2))
    x = math.cos(math.radians(lat1)) * math.sin(math.radians(lat2)) - (
        math.sin(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.cos(dlon)
    )
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


class GPSSimulator:
    """Moves active non-broken trucks smoothly along their assigned route polylines."""

    def __init__(self) -> None:
        s = get_settings()
        self.enabled: bool = s.GPS_SIMULATION_ENABLED
        self.tick_seconds: float = s.GPS_SIMULATION_TICK_SECONDS
        self.speed_multiplier: float = s.GPS_SIMULATION_SPEED_MULTIPLIER
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()
        self._tick_counter = 0

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._stop_event.clear()
            self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    def step_once(self) -> List[Dict]:
        """Advance all moving trucks by one simulation tick and return updated telemetry."""
        if not self.enabled:
            return []
        self._tick_counter += 1
        updates: List[Dict] = []

        db = SessionLocal()
        try:
            active_routes = (
                db.query(Route)
                .filter(Route.is_active.is_(True), Route.status == "Active")
                .all()
            )
            for route in active_routes:
                poly = route.polyline_json or []
                if len(poly) < 2:
                    continue
                veh = db.query(Vehicle).filter(Vehicle.id == route.vehicle_id).first()
                if not veh or veh.status in {"Breakdown", "Under Maintenance", "Available", "Idle"}:
                    continue

                prev_lat, prev_lon = veh.latitude, veh.longitude
                step = max(1, int(round(self.speed_multiplier / 6.0)))
                next_idx = route.current_waypoint_idx + step
                if next_idx >= len(poly):
                    # Loop smoothly along route in continuous simulation mode
                    next_idx = 0
                new_lat, new_lon = float(poly[next_idx][0]), float(poly[next_idx][1])
                heading = _bearing_deg(prev_lat, prev_lon, new_lat, new_lon)
                speed = round(42.0 + (route.id % 5) * 3.0, 1)

                route.current_waypoint_idx = next_idx
                veh.latitude = new_lat
                veh.longitude = new_lon
                veh.speed_kmh = speed
                veh.is_gps_simulated = True

                # Approximate distance increment
                veh.total_distance_km = round(float(veh.total_distance_km) + 0.35 * step, 2)

                # Append historical GPS log every 3rd tick to keep DB compact yet auditable
                if self._tick_counter % 3 == 0:
                    db.add(
                        VehicleLocation(
                            vehicle_id=veh.id,
                            latitude=new_lat,
                            longitude=new_lon,
                            speed_kmh=speed,
                            heading_deg=round(heading, 1),
                            source="simulated",
                        )
                    )

                updates.append(
                    {
                        "vehicle_id": veh.id,
                        "registration_number": veh.registration_number,
                        "latitude": round(new_lat, 6),
                        "longitude": round(new_lon, 6),
                        "speed_kmh": speed,
                        "heading_deg": round(heading, 1),
                        "status": veh.status,
                        "source": "simulated",
                        "route_progress_pct": round((next_idx / max(len(poly) - 1, 1)) * 100.0, 1),
                    }
                )
            db.commit()
        except Exception:
            db.rollback()
        finally:
            db.close()

        return updates

    async def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                await asyncio.sleep(self.tick_seconds)
                if not self.enabled or ws_manager.active_count == 0:
                    # Still advance gently only when clients are connected (avoids unnecessary DB churn)
                    continue
                updates = await asyncio.to_thread(self.step_once)
                if updates:
                    await ws_manager.broadcast("location_update", {"vehicles": updates, "simulated": True})
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(self.tick_seconds)


gps_simulator = GPSSimulator()
