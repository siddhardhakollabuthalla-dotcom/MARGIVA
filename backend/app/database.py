"""Database engine & session management supporting PostgreSQL/PostGIS and SQLite fallback."""

from __future__ import annotations

import os

from sqlalchemy import create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy.pool import NullPool

from .config import get_settings

settings = get_settings()

IS_SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))

# Normalize legacy postgres:// URLs and explicitly select psycopg2 dialect
# (SQLAlchemy 2.1+ defaults bare postgresql:// to psycopg v3)
database_url = settings.DATABASE_URL
if database_url.startswith("postgres://"):
    database_url = database_url.replace("postgres://", "postgresql+psycopg2://", 1)
elif database_url.startswith("postgresql://"):
    database_url = database_url.replace("postgresql://", "postgresql+psycopg2://", 1)

# Vercel serverless filesystem is read-only except /tmp
if IS_SERVERLESS and database_url.startswith("sqlite:///./"):
    database_url = database_url.replace("sqlite:///./", "sqlite:////tmp/", 1)

connect_args = {}
if database_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif "supabase.co" in database_url or "supabase.com" in database_url:
    connect_args = {"connect_timeout": 10}
    if "sslmode=" not in database_url:
        connect_args["sslmode"] = "require"

engine_kwargs = {"connect_args": connect_args, "future": True}
if IS_SERVERLESS and not database_url.startswith("sqlite"):
    # Reuse warm TLS connections under Vercel Fluid Compute without exceeding Supabase pooler limits.
    is_txn_pooler = ":6543/" in database_url
    engine_kwargs.update(
        pool_size=2 if is_txn_pooler else 1,
        max_overflow=3 if is_txn_pooler else 2,
        pool_timeout=15,
        pool_recycle=180,
        pool_pre_ping=True,
    )
else:
    engine_kwargs["pool_pre_ping"] = True

engine = create_engine(database_url, **engine_kwargs)

# Enable foreign keys in SQLite for full relational integrity
if database_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def is_postgres() -> bool:
    return database_url.startswith("postgres")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
