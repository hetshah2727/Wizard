from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


def new_report_id() -> str:
    return uuid.uuid4().hex


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_report_id)
    title: Mapped[str] = mapped_column(String(200), default="Untitled report")
    transcription: Mapped[str] = mapped_column(Text, default="")
    command_intent: Mapped[str] = mapped_column(String(40), default="unknown")
    requested_change: Mapped[str] = mapped_column(Text, default="")
    target_description: Mapped[str] = mapped_column(String(300), default="")
    original_image_path: Mapped[str] = mapped_column(String(300))
    annotated_image_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
    image_width: Mapped[int] = mapped_column(Integer, default=0)
    image_height: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)  # draft | saved
    source: Mapped[str] = mapped_column(String(20), default="voice")  # voice | manual | text
    vision_provider: Mapped[str] = mapped_column(String(40), default="")
    vision_model: Mapped[str] = mapped_column(String(100), default="")
    vision_status: Mapped[str] = mapped_column(String(30), default="")
    vision_message: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    annotations: Mapped[list["Annotation"]] = relationship(
        back_populates="report",
        cascade="all, delete-orphan",
        order_by="Annotation.order_index",
        lazy="selectin",
    )


class Annotation(Base):
    __tablename__ = "annotations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("reports.id", ondelete="CASCADE"), index=True
    )
    element_name: Mapped[str] = mapped_column(String(200), default="")
    x1: Mapped[int] = mapped_column(Integer)
    y1: Mapped[int] = mapped_column(Integer)
    x2: Mapped[int] = mapped_column(Integer)
    y2: Mapped[int] = mapped_column(Integer)
    annotation_type: Mapped[str] = mapped_column(String(20), default="rectangle")
    comment: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    color: Mapped[str] = mapped_column(String(9), default="#EF4444")
    source: Mapped[str] = mapped_column(String(10), default="ai")  # ai | ocr | manual
    order_index: Mapped[int] = mapped_column(Integer, default=0)

    report: Mapped[Report] = relationship(back_populates="annotations")
