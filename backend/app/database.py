"""Database engine & session management supporting PostgreSQL/PostGIS and SQLite fallback."""

from __future__ import annotations

from sqlalchemy import create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import get_settings

settings = get_settings()

# Normalize legacy postgres:// URLs (used by some hosts/Supabase snippets) for SQLAlchemy 2.x
database_url = settings.DATABASE_URL
if database_url.startswith("postgres://"):
    database_url = database_url.replace("postgres://", "postgresql://", 1)

connect_args = {}
if database_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif "supabase.co" in database_url or "supabase.com" in database_url:
    if "sslmode=" not in database_url:
        connect_args = {"sslmode": "require"}

engine = create_engine(
    database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    future=True,
)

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
    return settings.DATABASE_URL.startswith("postgres")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
