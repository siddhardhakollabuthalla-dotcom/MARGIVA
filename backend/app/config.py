"""Application configuration via environment variables."""

from __future__ import annotations

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    SECRET_KEY: str = "dev-fleetopt-change-this-secret-in-production-2026-key"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720

    # Supports PostgreSQL+PostGIS (postgresql://...) or instant local SQLite fallback
    DATABASE_URL: str = "sqlite:///./fleetopt.db"

    # Optional Supabase Auth verification (JWKS ES256/RS256 + /auth/v1/user fallback)
    SUPABASE_URL: str = ""
    SUPABASE_PUBLISHABLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""

    OSRM_URL: str = "https://router.project-osrm.org"
    ENABLE_OSRM: bool = False  # Set true in production / when internet or self-hosted OSRM is available
    OSRM_TIMEOUT_SECONDS: float = 4.0

    FUEL_PRICE_PER_LITER: float = 96.0
    DEFAULT_FUEL_EFFICIENCY_KM_PER_L: float = 4.0
    DRIVER_COST_PER_KM: float = 6.0
    MAINTENANCE_COST_PER_KM: float = 4.5

    GPS_SIMULATION_ENABLED: bool = True
    GPS_SIMULATION_TICK_SECONDS: float = 2.0
    GPS_SIMULATION_SPEED_MULTIPLIER: float = 8.0

    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
