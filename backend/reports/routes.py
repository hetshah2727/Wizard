from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from capture.image_processor import ImageValidationError, process_screenshot
from config import settings
from database import get_db
from reports import manager
from reports.models import Annotation
from reports.schemas import AnnotationIn, ReportList, ReportOut, ReportStats, ReportUpdate
from storage.local_storage import get_storage

router = APIRouter(prefix="/api/reports", tags=["reports"])
_annotations_adapter = TypeAdapter(list[AnnotationIn])


async def read_upload(file: UploadFile) -> bytes:
    """Read an upload while enforcing the size limit (never buffer unbounded data)."""
    chunks, total = [], 0
    while chunk := await file.read(1024 * 1024):
        total += len(chunk)
        if total > settings.max_image_bytes:
            raise HTTPException(413, f"File exceeds {settings.max_image_bytes // (1024 * 1024)} MB limit")
        chunks.append(chunk)
    return b"".join(chunks)


def _get_or_404(db: Session, report_id: str):
    report = manager.get_report(db, report_id)
    if report is None:
        raise HTTPException(404, "Report not found")
    return report


@router.post("", response_model=ReportOut, status_code=201)
async def create_report(
    image: UploadFile = File(..., description="Screenshot (PNG/JPEG/WebP)"),
    title: str = Form("", max_length=200),
    transcription: str = Form("", max_length=10_000),
    requested_change: str = Form("", max_length=4000),
    annotations: str = Form("[]", description="JSON array of annotations"),
    status: str = Form("saved", pattern="^(draft|saved)$"),
    db: Session = Depends(get_db),
):
    """Create a report manually (e.g. uploaded screenshot + hand-drawn annotations)."""
    try:
        processed = process_screenshot(await read_upload(image), image.content_type)
    except ImageValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        anns = _annotations_adapter.validate_python(json.loads(annotations or "[]"))
    except (json.JSONDecodeError, ValidationError) as exc:
        raise HTTPException(422, f"Invalid annotations: {exc}") from exc

    report = manager.create_draft(db, png_bytes=processed.png_bytes, width=processed.width,
                                  height=processed.height, transcript=transcription, command=None,
                                  vision=None, source="manual")
    report.command_intent = "manual"
    report.requested_change = requested_change
    if title:
        report.title = title
    report = manager.update_report(db, report, ReportUpdate(annotations=anns, status=status))
    return manager.to_out(report)


@router.get("", response_model=ReportList)
def list_reports(
    status: str = Query("saved", pattern="^(draft|saved|all)$"),
    q: str | None = Query(None, max_length=200),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    items, total = manager.list_reports(db, status=status, q=q, limit=limit, offset=offset)
    return ReportList(items=[manager.to_summary(r) for r in items], total=total)


@router.get("/stats", response_model=ReportStats)
def report_stats(db: Session = Depends(get_db)):
    return manager.stats(db)


@router.get("/{report_id}", response_model=ReportOut)
def get_report(report_id: str, db: Session = Depends(get_db)):
    return manager.to_out(_get_or_404(db, report_id))


@router.put("/{report_id}", response_model=ReportOut)
def update_report(report_id: str, body: ReportUpdate, db: Session = Depends(get_db)):
    """Edit title/annotations and/or save (status=saved). Re-renders the annotated image."""
    report = _get_or_404(db, report_id)
    return manager.to_out(manager.update_report(db, report, body))


@router.delete("/{report_id}", status_code=204)
def delete_report(report_id: str, db: Session = Depends(get_db)):
    manager.delete_report(db, _get_or_404(db, report_id))
    return Response(status_code=204)


def _image_response(key: str | None, filename: str, download: bool) -> Response:
    if not key:
        raise HTTPException(404, "Image not available")
    try:
        data = get_storage().read_bytes(key)
    except FileNotFoundError as exc:
        raise HTTPException(404, "Image file missing") from exc
    disposition = "attachment" if download else "inline"
    return Response(content=data, media_type="image/png", headers={
        "Content-Disposition": f'{disposition}; filename="{filename}"',
        "Cache-Control": "private, max-age=60",
        "X-Content-Type-Options": "nosniff",
    })


@router.get("/{report_id}/original")
def get_original(report_id: str, download: bool = False, db: Session = Depends(get_db)):
    report = _get_or_404(db, report_id)
    return _image_response(report.original_image_path, f"report-{report.id[:8]}-original.png", download)


@router.get("/{report_id}/annotated")
def get_annotated(report_id: str, download: bool = False, db: Session = Depends(get_db)):
    report = _get_or_404(db, report_id)
    return _image_response(report.annotated_image_path, f"report-{report.id[:8]}-annotated.png", download)


@router.get("/{report_id}/thumb")
def get_thumb(report_id: str, db: Session = Depends(get_db)):
    report = _get_or_404(db, report_id)
    try:
        data = manager.thumbnail(report)
    except FileNotFoundError as exc:
        raise HTTPException(404, "Image file missing") from exc
    return Response(content=data, media_type="image/jpeg", headers={
        "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.get("/{report_id}/export")
def export_report(report_id: str, db: Session = Depends(get_db)):
    report = _get_or_404(db, report_id)
    return JSONResponse(manager.export_json(report), headers={
        "Content-Disposition": f'attachment; filename="report-{report.id[:8]}.json"'})


__all__ = ["router", "read_upload", "Annotation"]
