"""SQLAlchemy engine/session setup.

SQLite is used by default; set DATABASE_URL (e.g. postgresql+psycopg://...)
to switch to PostgreSQL without code changes.
"""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from config import settings


class Base(DeclarativeBase):
    pass


_url = settings.resolved_database_url
_connect_args = {"check_same_thread": False} if _url.startswith("sqlite") else {}
engine = create_engine(_url, connect_args=_connect_args, pool_pre_ping=True)

if _url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record):  # enforce FK cascades, better concurrency
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA journal_mode=WAL")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Initialisation strategy: create tables idempotently on startup.

    For production/PostgreSQL, generate Alembic migrations from these models
    (`alembic revision --autogenerate`) instead of relying on create_all.
    """
    from reports import models  # noqa: F401  (register models)
    from storage import db_storage  # noqa: F401  (stored_files table, used when STORAGE_BACKEND=database)

    Base.metadata.create_all(bind=engine)
