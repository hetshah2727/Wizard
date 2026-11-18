from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

AnnotationTypeLiteral = Literal["circle", "rectangle", "arrow", "callout", "highlight", "marker"]


class AnnotationIn(BaseModel):
    element_name: str = Field(default="", max_length=200)
    x1: int = Field(ge=0, le=100_000)
    y1: int = Field(ge=0, le=100_000)
    x2: int = Field(ge=0, le=100_000)
    y2: int = Field(ge=0, le=100_000)
    annotation_type: AnnotationTypeLiteral = "rectangle"
    comment: str = Field(default="", max_length=2000)
    confidence: float | None = Field(default=None, ge=0, le=1)
    color: str = Field(default="#EF4444", pattern=r"^#[0-9a-fA-F]{6}$")
    source: Literal["ai", "ocr", "manual"] = "manual"

    @model_validator(mode="after")
    def _check_box(self) -> "AnnotationIn":
        if self.x2 < self.x1:
            self.x1, self.x2 = self.x2, self.x1
        if self.y2 < self.y1:
            self.y1, self.y2 = self.y2, self.y1
        if self.x2 - self.x1 < 2 or self.y2 - self.y1 < 2:
            raise ValueError("Bounding box must be at least 2x2 pixels")
        return self


class AnnotationOut(AnnotationIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class ReportUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    requested_change: str | None = Field(default=None, max_length=4000)
    annotations: list[AnnotationIn] | None = Field(default=None, max_length=50)
    status: Literal["draft", "saved"] | None = None


class ReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    transcription: str
    command_intent: str
    requested_change: str
    target_description: str
    status: str
    source: str
    image_width: int
    image_height: int
    vision_provider: str
    vision_model: str
    vision_status: str
    vision_message: str
    created_at: datetime
    updated_at: datetime
    annotations: list[AnnotationOut]
    original_url: str = ""
    annotated_url: str = ""


class ReportSummary(BaseModel):
    id: str
    title: str
    status: str
    command_intent: str
    requested_change: str
    transcription: str = ""
    created_at: datetime
    annotation_count: int
    annotated_url: str
    original_url: str
    thumb_url: str = ""


class ReportList(BaseModel):
    items: list[ReportSummary]
    total: int


class ReportStats(BaseModel):
    total_reports: int
    drafts: int
    last_7_days: int
    total_annotations: int
