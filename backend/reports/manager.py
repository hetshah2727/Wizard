"""Report persistence + rendering orchestration."""

from __future__ import annotations

import io
import logging
import re
import wave
from datetime import datetime, timedelta, timezone

import numpy as np
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from annotation.renderer import RenderAnnotation, render_annotations
from config import settings
from intelligence.schemas import ParsedCommand, VisionElement, VisionResult
from reports.models import Annotation, Report, new_report_id
from reports.schemas import AnnotationIn, ReportOut, ReportSummary, ReportUpdate
from storage.local_storage import get_storage

logger = logging.getLogger(__name__)

ANNOTATION_COLORS = ["#EF4444", "#F59E0B", "#3B82F6", "#10B981", "#8B5CF6", "#EC4899"]


def _keys(report_id: str) -> tuple[str, str]:
    return f"reports/{report_id}/original.png", f"reports/{report_id}/annotated.png"


def _short(text: str, limit: int = 70) -> str:
    """First sentence, cut at a word boundary — titles must scan in a list."""
    text = " ".join(text.split())
    text = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0].rstrip(".!? ")
    if len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0].rstrip(",;:- ") + "…"
    return text


def make_title(command: ParsedCommand | None, transcript: str, suggested: str = "") -> str:
    if suggested.strip():
        title = suggested
    elif command and command.requested_change:
        title = command.requested_change
    elif command and command.target:
        title = f"Review {command.target}"
    else:
        title = transcript.strip() or "Screen capture"
    title = _short(title.strip())
    return (title[:1].upper() + title[1:])[:120] or "Screen capture"


def _to_render(anns) -> list[RenderAnnotation]:
    return [RenderAnnotation(x1=a.x1, y1=a.y1, x2=a.x2, y2=a.y2, annotation_type=a.annotation_type,
                             comment=a.comment or "", element_name=a.element_name or "", color=a.color)
            for a in anns]


def _clamp_annotation(a: AnnotationIn, w: int, h: int) -> AnnotationIn | None:
    x1, x2 = max(0, min(a.x1, w - 1)), max(1, min(a.x2, w))
    y1, y2 = max(0, min(a.y1, h - 1)), max(1, min(a.y2, h))
    if x2 - x1 < 2 or y2 - y1 < 2:
        return None
    return a.model_copy(update=dict(x1=x1, y1=y1, x2=x2, y2=y2))


def render_and_store(report: Report) -> None:
    storage = get_storage()
    original = storage.read_bytes(report.original_image_path)
    annotated = render_annotations(original, _to_render(report.annotations))
    _, annotated_key = _keys(report.id)
    storage.save_bytes(annotated_key, annotated)
    report.annotated_image_path = annotated_key
    try:
        storage.save_bytes(_thumb_key(report.id), make_thumb(annotated, _boxes(report.annotations)))
    except Exception as exc:  # the list falls back to generating it on request
        logger.warning("thumbnail failed for %s: %s", report.id, exc)


def _thumb_key(report_id: str) -> str:
    return f"reports/{report_id}/thumb.jpg"


def _boxes(anns) -> list[tuple[int, int, int, int]]:
    return [(a.x1, a.y1, a.x2, a.y2) for a in anns]


THUMB_SIZE = (480, 288)  # 5:3


def make_thumb(annotated_png: bytes, boxes: list[tuple[int, int, int, int]], size=THUMB_SIZE) -> bytes:
    """A small JPEG zoomed onto the marked area, so a list row shows *what* was flagged."""
    from PIL import Image

    im = Image.open(io.BytesIO(annotated_png)).convert("RGB")
    W, H = im.size
    tw, th = size
    aspect = tw / th
    if boxes:
        x1, y1 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x2, y2 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        # room for the pencil loop, the number badge and the comment label drawn around the box
        pad = max(0.3 * max(x2 - x1, y2 - y1), 0.05 * W)
        x1, y1, x2, y2 = x1 - pad, y1 - pad * 1.4, x2 + pad, y2 + pad
    else:
        x1, y1, x2, y2 = 0, 0, W, W / aspect
    w, h = x2 - x1, y2 - y1
    if w / h < aspect:  # widen / heighten to the thumbnail's shape around the same centre
        cx, w = (x1 + x2) / 2, h * aspect
        x1, x2 = cx - w / 2, cx + w / 2
    else:
        cy, h = (y1 + y2) / 2, w / aspect
        y1, y2 = cy - h / 2, cy + h / 2
    if w > W or h > H:  # bigger than the screenshot: show it whole
        s = min(W / w, H / h)
        cx, cy, w, h = (x1 + x2) / 2, (y1 + y2) / 2, w * s, h * s
        x1, y1 = cx - w / 2, cy - h / 2
    x1 = min(max(0, x1), W - w)
    y1 = min(max(0, y1), H - h)
    crop = im.crop((round(x1), round(y1), round(x1 + w), round(y1 + h))).resize(size, Image.LANCZOS)
    buf = io.BytesIO()
    crop.save(buf, format="JPEG", quality=84, optimize=True)
    return buf.getvalue()


def thumbnail(report: Report) -> bytes:
    """Stored thumbnail, generated (and stored) on first request for older reports."""
    storage = get_storage()
    key = _thumb_key(report.id)
    try:
        return storage.read_bytes(key)
    except FileNotFoundError:
        data = make_thumb(storage.read_bytes(report.annotated_image_path or report.original_image_path),
                          _boxes(report.annotations))
        storage.save_bytes(key, data)
        return data


def elements_to_annotations(elements: list[VisionElement], start_index: int = 0) -> list[Annotation]:
    out = []
    for i, e in enumerate(elements):
        out.append(Annotation(
            element_name=e.element, x1=e.bbox.x1, y1=e.bbox.y1, x2=e.bbox.x2, y2=e.bbox.y2,
            annotation_type=e.shape.value, comment=e.comment, confidence=e.confidence,
            color=ANNOTATION_COLORS[(start_index + i) % len(ANNOTATION_COLORS)], source=e.source,
            order_index=start_index + i,
        ))
    return out


def create_draft(
    db: Session,
    *,
    png_bytes: bytes,
    width: int,
    height: int,
    transcript: str,
    command: ParsedCommand | None,
    vision: VisionResult | None,
    source: str = "voice",
    audio: np.ndarray | None = None,
) -> Report:
    report_id = new_report_id()
    original_key, _ = _keys(report_id)
    get_storage().save_bytes(original_key, png_bytes)
    report = Report(
        id=report_id,
        title=make_title(command, transcript, vision.title if vision else ""),
        transcription=transcript,
        command_intent=command.intent.value if command else "capture_screen",
        requested_change=(command.requested_change or "") if command else "",
        target_description=(command.target or "") if command else "",
        original_image_path=original_key,
        image_width=width,
        image_height=height,
        status="draft",
        source=source,
        vision_provider=vision.provider if vision else "",
        vision_model=vision.model if vision else "",
        vision_status=vision.status.value if vision else "",
        vision_message=vision.message if vision else "",
    )
    if vision:
        report.annotations = elements_to_annotations(vision.elements)
    render_and_store(report)
    if audio is not None and settings.retain_audio:
        save_audio(report_id, audio)
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


def add_elements(db: Session, report: Report, elements: list[VisionElement], transcript: str,
                 command: ParsedCommand, title: str = "") -> Report:
    """Append annotations from a follow-up voice command to an existing draft."""
    if title and elements and not report.annotations:
        report.title = make_title(command, transcript, title)  # "capture this" first, then "circle X"
    report.annotations.extend(elements_to_annotations(elements, start_index=len(report.annotations)))
    report.transcription = (report.transcription + "\n" + transcript).strip()
    if command.requested_change:
        report.requested_change = "\n".join(filter(None, [report.requested_change, command.requested_change]))
    render_and_store(report)
    db.commit()
    db.refresh(report)
    return report


def relocate_elements(db: Session, report: Report, elements: list[VisionElement], transcript: str) -> tuple[Report, int]:
    """"Redo the marks": move the draft's AI annotations onto freshly located boxes.

    Elements are matched to existing annotations by name (falling back to order when the model
    renamed everything); shape, colour, number and comment of each mark stay the same.
    Returns (report, number of marks moved)."""
    from difflib import SequenceMatcher

    ai = [a for a in report.annotations if a.source == "ai"]
    pool = list(elements)
    moved = 0
    by_order = len(pool) == len(ai)
    for i, a in enumerate(ai):
        if not pool:
            break
        scored = [(SequenceMatcher(None, (a.element_name or "").lower(), e.element.lower()).ratio(), e) for e in pool]
        ratio, best = max(scored, key=lambda t: t[0])
        if ratio < 0.6:
            if not by_order:
                continue
            best = elements[i] if elements[i] in pool else pool[0]
        pool.remove(best)
        b = best.bbox
        if (a.x1, a.y1, a.x2, a.y2) != (b.x1, b.y1, b.x2, b.y2):
            a.x1, a.y1, a.x2, a.y2 = b.x1, b.y1, b.x2, b.y2
            moved += 1
    report.transcription = (report.transcription + "\n" + transcript).strip()
    render_and_store(report)
    db.commit()
    db.refresh(report)
    return report, moved


def save_audio(report_id: str, audio: np.ndarray) -> None:
    buf = io.BytesIO()
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(pcm.tobytes())
    get_storage().save_bytes(f"reports/{report_id}/command.wav", buf.getvalue())


def update_report(db: Session, report: Report, update: ReportUpdate) -> Report:
    if update.title is not None:
        report.title = update.title.strip() or report.title
    if update.requested_change is not None:
        report.requested_change = update.requested_change
    if update.annotations is not None:
        clean = [c for c in (_clamp_annotation(a, report.image_width, report.image_height)
                             for a in update.annotations) if c]
        report.annotations = [
            Annotation(element_name=a.element_name, x1=a.x1, y1=a.y1, x2=a.x2, y2=a.y2,
                       annotation_type=a.annotation_type, comment=a.comment, confidence=a.confidence,
                       color=a.color, source=a.source, order_index=i)
            for i, a in enumerate(clean)
        ]
        db.flush()
        render_and_store(report)
    if update.status is not None:
        report.status = update.status
    report.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(report)
    return report


def delete_report(db: Session, report: Report) -> None:
    get_storage().delete_prefix(f"reports/{report.id}")
    db.delete(report)
    db.commit()


def get_report(db: Session, report_id: str) -> Report | None:
    if not report_id.isalnum() or len(report_id) != 32:
        return None
    return db.get(Report, report_id)


def list_reports(db: Session, *, status: str | None, q: str | None, limit: int, offset: int):
    stmt = select(Report)
    count_stmt = select(func.count(Report.id))
    if status and status != "all":
        stmt = stmt.where(Report.status == status)
        count_stmt = count_stmt.where(Report.status == status)
    if q:
        like = f"%{q.strip()}%"
        cond = or_(Report.title.ilike(like), Report.transcription.ilike(like), Report.requested_change.ilike(like))
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    total = db.scalar(count_stmt) or 0
    items = db.scalars(stmt.order_by(Report.created_at.desc()).limit(limit).offset(offset)).all()
    return items, total


def stats(db: Session) -> dict:
    since = datetime.now(timezone.utc) - timedelta(days=7)
    return {
        "total_reports": db.scalar(select(func.count(Report.id)).where(Report.status == "saved")) or 0,
        "drafts": db.scalar(select(func.count(Report.id)).where(Report.status == "draft")) or 0,
        "last_7_days": db.scalar(select(func.count(Report.id)).where(Report.status == "saved",
                                                                   Report.created_at >= since)) or 0,
        "total_annotations": db.scalar(select(func.count(Annotation.id)).join(Report)
                                       .where(Report.status == "saved")) or 0,
    }


def cleanup_stale_drafts(db: Session) -> int:
    cutoff = datetime.now(timezone.utc) - timedelta(hours=settings.draft_ttl_hours)
    stale = db.scalars(select(Report).where(Report.status == "draft", Report.created_at < cutoff)).all()
    for r in stale:
        delete_report(db, r)
    return len(stale)


# --------------------------------------------------------------------------- serialisation
def _urls(report_id: str, updated: datetime | None) -> tuple[str, str]:
    v = int(updated.timestamp()) if updated else 0
    return (f"/api/reports/{report_id}/original", f"/api/reports/{report_id}/annotated?v={v}")


def _thumb_url(report_id: str, updated: datetime | None) -> str:
    return f"/api/reports/{report_id}/thumb?v={int(updated.timestamp()) if updated else 0}"


def to_out(report: Report) -> ReportOut:
    out = ReportOut.model_validate(report)
    out.original_url, out.annotated_url = _urls(report.id, report.updated_at)
    return out


def to_summary(report: Report) -> ReportSummary:
    original_url, annotated_url = _urls(report.id, report.updated_at)
    return ReportSummary(
        id=report.id, title=report.title, status=report.status, command_intent=report.command_intent,
        requested_change=report.requested_change, transcription=report.transcription or "",
        created_at=report.created_at,
        annotation_count=len(report.annotations), annotated_url=annotated_url, original_url=original_url,
        thumb_url=_thumb_url(report.id, report.updated_at),
    )


def export_json(report: Report) -> dict:
    """Structured bug report suitable for attaching to an issue tracker."""
    return {
        "schema": "voice-visual-agent/bug-report@1",
        "report_id": report.id,
        "title": report.title,
        "status": report.status,
        "created_at": report.created_at.isoformat(),
        "updated_at": report.updated_at.isoformat() if report.updated_at else None,
        "voice": {"transcription": report.transcription, "intent": report.command_intent},
        "requested_change": report.requested_change,
        "target_description": report.target_description,
        "screenshot": {
            "width": report.image_width, "height": report.image_height,
            "original": f"/api/reports/{report.id}/original",
            "annotated": f"/api/reports/{report.id}/annotated",
        },
        "vision": {"provider": report.vision_provider, "model": report.vision_model,
                   "status": report.vision_status, "message": report.vision_message},
        "annotations": [
            {
                "index": i + 1, "element": a.element_name, "type": a.annotation_type, "comment": a.comment,
                "bbox": {"x1": a.x1, "y1": a.y1, "x2": a.x2, "y2": a.y2},
                "confidence": a.confidence, "color": a.color, "source": a.source,
            }
            for i, a in enumerate(report.annotations)
        ],
    }
