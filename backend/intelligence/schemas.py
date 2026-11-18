"""Shared domain schemas for command understanding and vision."""

from __future__ import annotations

from enum import Enum

from pydantic import BaseModel, Field, field_validator, model_validator


class Intent(str, Enum):
    CAPTURE_SCREEN = "capture_screen"  # take a screenshot only
    ANNOTATE_ELEMENT = "annotate_element"  # locate + annotate a UI element
    HIGHLIGHT_REGION = "highlight_region"
    ADD_COMMENT = "add_comment"
    SAVE_REPORT = "save_report"
    CANCEL = "cancel"
    DISMISS = "dismiss"  # "no thanks", "that's all" — end the conversation turn, keep the draft
    UNKNOWN = "unknown"


class AnnotationType(str, Enum):
    CIRCLE = "circle"
    RECTANGLE = "rectangle"
    ARROW = "arrow"
    CALLOUT = "callout"
    HIGHLIGHT = "highlight"
    MARKER = "marker"


class ParsedCommand(BaseModel):
    intent: Intent
    target: str | None = None
    requested_change: str | None = None
    annotation_type: AnnotationType = AnnotationType.RECTANGLE
    shape_explicit: bool = False  # user named the shape (circle/box/arrow...)
    comment: str | None = None
    requires_capture: bool = False  # user explicitly asked for a (new) screenshot
    deictic: bool = False  # "this"/"here" — vision should use cursor/focus hints
    redo: bool = False  # "redo the circles" — re-locate the marks already on the draft
    raw_text: str = ""
    parser: str = "rules"

    @property
    def needs_vision(self) -> bool:
        return self.intent in (Intent.ANNOTATE_ELEMENT, Intent.HIGHLIGHT_REGION, Intent.ADD_COMMENT)


class BBox(BaseModel):
    """Pixel coordinates in the ORIGINAL screenshot (x2/y2 exclusive-ish)."""

    x1: int
    y1: int
    x2: int
    y2: int

    @model_validator(mode="after")
    def _order(self) -> "BBox":
        if self.x2 < self.x1:
            self.x1, self.x2 = self.x2, self.x1
        if self.y2 < self.y1:
            self.y1, self.y2 = self.y2, self.y1
        return self

    @property
    def width(self) -> int:
        return self.x2 - self.x1

    @property
    def height(self) -> int:
        return self.y2 - self.y1

    def clamp(self, width: int, height: int) -> "BBox":
        return BBox(
            x1=max(0, min(self.x1, width - 1)),
            y1=max(0, min(self.y1, height - 1)),
            x2=max(1, min(self.x2, width)),
            y2=max(1, min(self.y2, height)),
        )


class CursorHint(BaseModel):
    x: float = Field(ge=0)
    y: float = Field(ge=0)


class VisionRequest(BaseModel):
    image_bytes: bytes
    mime_type: str = "image/png"
    width: int
    height: int
    transcript: str
    command: ParsedCommand
    cursor: CursorHint | None = None


class VisionElement(BaseModel):
    element: str
    bbox: BBox
    shape: AnnotationType = AnnotationType.RECTANGLE
    comment: str = ""
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source: str = "ai"

    @field_validator("confidence", mode="before")
    @classmethod
    def _clip_conf(cls, v):
        try:
            return max(0.0, min(1.0, float(v)))
        except (TypeError, ValueError):
            return 0.0


class VisionStatus(str, Enum):
    SUCCESS = "success"
    AMBIGUOUS = "ambiguous"
    NOT_FOUND = "not_found"
    INVALID_COORDINATES = "invalid_coordinates"
    ERROR = "error"
    SKIPPED = "skipped"  # e.g. no cloud consent and no local provider


class VisionResult(BaseModel):
    status: VisionStatus
    elements: list[VisionElement] = Field(default_factory=list)  # confident, will be drawn
    candidates: list[VisionElement] = Field(default_factory=list)  # low confidence suggestions
    message: str = ""
    provider: str = ""
    model: str = ""
    title: str = ""  # short report title suggested by the vision model (empty if none)
