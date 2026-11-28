"""Screenshots and other report files stored in the database (STORAGE_BACKEND=database).

For hosts whose disk is wiped on every restart (e.g. a free Hugging Face Space): the files live in
the same database as the reports (e.g. Neon Postgres), so nothing is lost when the server sleeps
or restarts. Same five methods as LocalStorage; the rest of the app doesn't know the difference.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, LargeBinary, String, delete, select
from sqlalchemy.orm import Mapped, mapped_column

from database import Base, SessionLocal
from storage.local_storage import StorageBackend, validate_key


class StoredFile(Base):
    __tablename__ = "stored_files"

    key: Mapped[str] = mapped_column(String(300), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class DatabaseStorage(StorageBackend):
    def save_bytes(self, key: str, data: bytes) -> str:
        validate_key(key)
        with SessionLocal() as db:
            row = db.get(StoredFile, key)
            if row is None:
                db.add(StoredFile(key=key, data=data))
            else:
                row.data = data
                row.updated_at = datetime.now(timezone.utc)
            db.commit()
        return key

    def read_bytes(self, key: str) -> bytes:
        validate_key(key)
        with SessionLocal() as db:
            data = db.scalar(select(StoredFile.data).where(StoredFile.key == key))
        if data is None:
            raise FileNotFoundError(key)
        return bytes(data)

    def exists(self, key: str) -> bool:
        validate_key(key)
        with SessionLocal() as db:
            return db.scalar(select(StoredFile.key).where(StoredFile.key == key)) is not None

    def delete(self, key: str) -> None:
        validate_key(key)
        with SessionLocal() as db:
            db.execute(delete(StoredFile).where(StoredFile.key == key))
            db.commit()

    def delete_prefix(self, prefix: str) -> None:
        base = validate_key(prefix.rstrip("/")) + "/"
        # escape LIKE wildcards so a key prefix can never match more than its own folder
        pattern = base.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        with SessionLocal() as db:
            db.execute(delete(StoredFile).where(StoredFile.key.like(pattern, escape="\\")))
            db.commit()
