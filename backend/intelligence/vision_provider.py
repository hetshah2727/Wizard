"""Vision provider abstraction + locator service.

The core workflow only depends on :class:`VisionProvider`. Gemini is the
default cloud implementation; PaddleOCR is a local text-based fallback; a local
VLM (e.g. Qwen2.5-VL via an OpenAI-compatible server) can be added by
implementing ``locate`` and registering it in :func:`_build_provider`.
"""

from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod

from config import settings
from intelligence.schemas import (
    BBox,
    VisionElement,
    VisionRequest,
    VisionResult,
    VisionStatus,
)

logger = logging.getLogger(__name__)


class VisionProviderError(Exception):
    """Raised for provider failures (network, quota, auth, bad output)."""

    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


class VisionProvider(ABC):
    name: str = "base"
    model: str = ""
    is_cloud: bool = False

    @abstractmethod
    def available(self) -> tuple[bool, str]:
        """(usable?, reason if not)."""

    @abstractmethod
    async def locate(self, request: VisionRequest) -> VisionResult:
        """Identify the requested element(s). Must never invent coordinates."""


# --------------------------------------------------------------------------- coordinates
_PAGE_WORDS = {"page", "screen", "whole", "entire", "everything", "layout", "window"}


def normalised_to_bbox(box: list[float], width: int, height: int) -> BBox | None:
    """Convert a Gemini-style [ymin, xmin, ymax, xmax] box on a 0-1000 grid to
    pixel coordinates of the original screenshot. Returns None if invalid."""
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = (float(v) for v in box)
    except (TypeError, ValueError):
        return None
    vals = (ymin, xmin, ymax, xmax)
    if any(v != v for v in vals):  # NaN
        return None
    if any(v < -5 or v > 1005 for v in vals):  # outside the normalised grid
        return None
    ymin, xmin, ymax, xmax = (min(1000.0, max(0.0, v)) for v in vals)
    if ymax <= ymin or xmax <= xmin:
        return None
    return BBox(
        x1=round(xmin / 1000 * width),
        y1=round(ymin / 1000 * height),
        x2=round(xmax / 1000 * width),
        y2=round(ymax / 1000 * height),
    )


def validate_bbox(bbox: BBox, width: int, height: int, target: str | None = None) -> BBox | None:
    """Clamp to the image and reject degenerate / implausible boxes."""
    b = bbox.clamp(width, height)
    if b.width < 3 or b.height < 3:
        return None
    area_ratio = (b.width * b.height) / float(max(1, width * height))
    page_like = bool(target) and any(w in _PAGE_WORDS for w in (target or "").lower().split())
    if area_ratio > 0.97 and not page_like:
        return None  # "the whole screenshot" is not an element identification
    return b


def split_by_confidence(elements: list[VisionElement]) -> tuple[list[VisionElement], list[VisionElement]]:
    confident = [e for e in elements if e.confidence >= settings.vision_min_confidence]
    weak = [e for e in elements if e.confidence < settings.vision_min_confidence]
    return confident, weak


# --------------------------------------------------------------------------- factory
_providers: dict[str, VisionProvider] = {}


def _build_provider(name: str) -> VisionProvider | None:
    if name == "gemini":
        from intelligence.gemini_provider import GeminiVisionProvider

        return GeminiVisionProvider()
    if name == "ocr":
        from intelligence.ocr_provider import OCRVisionProvider

        return OCRVisionProvider()
    return None


def get_provider(name: str) -> VisionProvider | None:
    if name not in _providers:
        p = _build_provider(name)
        if p is None:
            return None
        _providers[name] = p
    return _providers[name]


def provider_status() -> dict:
    primary = get_provider(settings.vision_provider)
    ok, reason = primary.available() if primary else (False, "Vision provider disabled (VISION_PROVIDER=none)")
    ocr = get_provider("ocr") if settings.ocr_fallback_enabled else None
    ocr_ok, ocr_reason = ocr.available() if ocr else (False, "disabled")
    return {
        "provider": settings.vision_provider,
        "model": primary.model if primary else "",
        "is_cloud": bool(primary and primary.is_cloud),
        "available": ok,
        "reason": reason,
        "requires_consent": bool(primary and primary.is_cloud and settings.require_cloud_consent),
        "ocr_fallback": {"enabled": settings.ocr_fallback_enabled, "available": ocr_ok, "reason": ocr_reason},
        "min_confidence": settings.vision_min_confidence,
    }


# --------------------------------------------------------------------------- service
async def locate_elements(request: VisionRequest, *, cloud_consent: bool) -> VisionResult:
    """Run the configured provider, honouring consent, with OCR fallback."""
    primary = get_provider(settings.vision_provider)
    result: VisionResult | None = None
    notes: list[str] = []
    # OCR for box refinement runs while the cloud model thinks, so it adds ~no latency
    words_task = None
    if settings.vision_refine and primary is not None and settings.vision_provider != "ocr":
        from intelligence.refine import ocr_words

        words_task = asyncio.create_task(asyncio.to_thread(ocr_words, request.image_bytes))
    try:
        result = await _locate(primary, request, cloud_consent, notes)
    except BaseException:
        if words_task:
            words_task.cancel()
        raise
    if words_task is not None:
        words = await words_task
        if result.provider == primary.name and (result.elements or result.candidates):
            result = await asyncio.to_thread(_refined, result, request.image_bytes, words)
    return result


def _refined(result: VisionResult, png: bytes, words) -> VisionResult:
    """Snap AI boxes onto the real UI elements (see intelligence.refine); never fails the request."""
    from intelligence.refine import refine_elements

    try:
        return result.model_copy(update={
            "elements": refine_elements(result.elements, png, words),
            "candidates": refine_elements(result.candidates, png, words),
        })
    except Exception as exc:  # refinement is best-effort
        logger.warning("Box refinement failed: %s", exc)
        return result


async def _locate(primary: VisionProvider | None, request: VisionRequest, cloud_consent: bool,
                  notes: list[str]) -> VisionResult:
    result: VisionResult | None = None

    if primary is None:
        notes.append("AI vision is disabled.")
    else:
        ok, reason = primary.available()
        if primary.is_cloud and settings.require_cloud_consent and not cloud_consent:
            notes.append("Cloud vision skipped: you have not consented to sending screenshots to "
                         f"{primary.name}. Enable it in the agent settings or select the element manually.")
        elif not ok:
            notes.append(reason)
        else:
            try:
                result = await primary.locate(request)
            except VisionProviderError as exc:
                logger.warning("Vision provider %s failed: %s", primary.name, exc)
                result = VisionResult(status=VisionStatus.ERROR, message=str(exc),
                                      provider=primary.name, model=primary.model)

    needs_fallback = result is None or result.status in (
        VisionStatus.ERROR, VisionStatus.NOT_FOUND, VisionStatus.INVALID_COORDINATES)
    if needs_fallback and settings.ocr_fallback_enabled and request.command.target and settings.vision_provider != "ocr":
        ocr = get_provider("ocr")
        ocr_ok, _ = ocr.available() if ocr else (False, "")
        if ocr and ocr_ok:
            try:
                ocr_result = await ocr.locate(request)
                if ocr_result.status in (VisionStatus.SUCCESS, VisionStatus.AMBIGUOUS):
                    prefix = (result.message + " ") if result and result.message else " ".join(notes) + " "
                    ocr_result.message = (prefix + "Located via local OCR fallback — please verify.").strip()
                    return ocr_result
            except Exception as exc:  # OCR is best-effort
                logger.warning("OCR fallback failed: %s", exc)

    if result is None:
        return VisionResult(status=VisionStatus.SKIPPED, message=" ".join(notes) or "No vision provider available.",
                            provider=primary.name if primary else "none", model=primary.model if primary else "")
    return result
