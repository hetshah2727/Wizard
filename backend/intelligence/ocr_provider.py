"""Optional local OCR-based locator (PaddleOCR + OpenCV).

Used as a fallback when cloud vision is unavailable, not consented to, or
fails. It can only locate elements identified by visible text ("the login
button", "the 'Sign up' link"). Install with ``pip install -r requirements-ocr.txt``.
"""

from __future__ import annotations

import asyncio
import importlib.util
import logging
import re
import threading
from difflib import SequenceMatcher

import cv2
import numpy as np

from config import settings
from intelligence.command_parser import UI_NOUNS
from intelligence.schemas import BBox, VisionElement, VisionRequest, VisionResult, VisionStatus
from intelligence.vision_provider import VisionProvider, validate_bbox

logger = logging.getLogger(__name__)

_GENERIC = set(UI_NOUNS) | {"the", "this", "that", "a", "an", "labelled", "labeled", "on", "at", "top", "bottom",
                            "left", "right", "of", "in"}


def _keywords(target: str) -> list[str]:
    quoted = re.findall(r"'([^']+)'", target)
    if quoted:
        return [q.lower() for q in quoted]
    words = [w for w in re.findall(r"[a-z0-9]+", target.lower()) if w not in _GENERIC]
    return [" ".join(words)] if words else []


def _expand_to_container(gray: np.ndarray, box: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    """Grow a text box to the enclosing control (button/input) using edges."""
    x1, y1, x2, y2 = box
    h = max(1, y2 - y1)
    H, W = gray.shape[:2]
    mx, my = int(h * 3), int(h * 1.5)
    rx1, ry1, rx2, ry2 = max(0, x1 - mx), max(0, y1 - my), min(W, x2 + mx), min(H, y2 + my)
    roi = gray[ry1:ry2, rx1:rx2]
    if roi.size == 0:
        return box
    edges = cv2.Canny(roi, 30, 90)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=1)
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    text_area = (x2 - x1) * (y2 - y1)
    best = None
    for c in contours:
        cx, cy, cw, ch = cv2.boundingRect(c)
        ax1, ay1, ax2, ay2 = cx + rx1, cy + ry1, cx + rx1 + cw, cy + ry1 + ch
        contains = ax1 <= x1 + 2 and ay1 <= y1 + 2 and ax2 >= x2 - 2 and ay2 >= y2 - 2
        area = cw * ch
        if contains and text_area * 1.1 < area < text_area * 12 and (best is None or area < best[4]):
            best = (ax1, ay1, ax2, ay2, area)
    if best:
        return best[:4]
    pad_x, pad_y = int(h * 0.6), int(h * 0.35)  # heuristic control padding
    return max(0, x1 - pad_x), max(0, y1 - pad_y), min(W, x2 + pad_x), min(H, y2 + pad_y)


class OCRVisionProvider(VisionProvider):
    name = "paddleocr"
    model = "PP-OCR"
    is_cloud = False

    def __init__(self) -> None:
        self._ocr = None
        self._lock = threading.Lock()

    def available(self) -> tuple[bool, str]:
        if importlib.util.find_spec("paddleocr") is None:
            return False, "PaddleOCR not installed (optional: pip install -r requirements-ocr.txt)."
        return True, ""

    def _engine(self):
        if self._ocr is None:
            from paddleocr import PaddleOCR

            try:  # PaddleOCR 3.x
                self._ocr = PaddleOCR(lang=settings.ocr_language, use_doc_orientation_classify=False,
                                      use_doc_unwarping=False, use_textline_orientation=False)
            except TypeError:  # PaddleOCR 2.x
                self._ocr = PaddleOCR(lang=settings.ocr_language, use_angle_cls=False, show_log=False)
        return self._ocr

    def _run_ocr(self, bgr: np.ndarray) -> list[tuple[str, float, tuple[int, int, int, int]]]:
        with self._lock:
            engine = self._engine()
            items: list[tuple[str, float, tuple[int, int, int, int]]] = []
            if hasattr(engine, "predict"):
                for res in engine.predict(bgr):
                    data = res.json.get("res", res) if hasattr(res, "json") else res
                    texts, scores, boxes = data["rec_texts"], data["rec_scores"], data["rec_boxes"]
                    for t, s, b in zip(texts, scores, boxes):
                        b = [int(v) for v in b]
                        items.append((t, float(s), (b[0], b[1], b[2], b[3])))
            else:
                for line in (engine.ocr(bgr, cls=False) or [[]])[0] or []:
                    pts, (t, s) = line
                    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
                    items.append((t, float(s), (int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys)))))
            return items

    def _locate_sync(self, request: VisionRequest) -> VisionResult:
        target = request.command.target or ""
        kws = _keywords(target)
        if not kws:
            return VisionResult(status=VisionStatus.NOT_FOUND, provider=self.name, model=self.model,
                                message="OCR can only find elements with visible text labels.")
        arr = cv2.imdecode(np.frombuffer(request.image_bytes, np.uint8), cv2.IMREAD_COLOR)
        if arr is None:
            return VisionResult(status=VisionStatus.ERROR, provider=self.name, message="Could not decode image.")
        gray = cv2.cvtColor(arr, cv2.COLOR_BGR2GRAY)
        found: list[VisionElement] = []
        for text, score, box in self._run_ocr(arr):
            norm = re.sub(r"[^a-z0-9 ]", "", text.lower()).strip()
            for kw in kws:
                ratio = 1.0 if kw == norm else SequenceMatcher(None, kw, norm).ratio()
                if kw in norm and len(norm) <= len(kw) * 2.5:
                    ratio = max(ratio, 0.9)
                if ratio >= 0.8:
                    ex = _expand_to_container(gray, box)
                    bbox = validate_bbox(BBox(x1=ex[0], y1=ex[1], x2=ex[2], y2=ex[3]),
                                         request.width, request.height, target)
                    if bbox:
                        found.append(VisionElement(
                            element=f"{text.strip()} ({target})", bbox=bbox, shape=request.command.annotation_type,
                            comment=request.command.comment or "", confidence=round(0.7 * ratio * min(1, score), 3),
                            source="ocr"))
        base = dict(provider=self.name, model=self.model)
        if not found:
            return VisionResult(status=VisionStatus.NOT_FOUND, message=f"No text matching '{kws[0]}' found.", **base)
        found.sort(key=lambda e: -e.confidence)
        if len(found) > 1:
            return VisionResult(status=VisionStatus.AMBIGUOUS, candidates=found[:5],
                                message=f"Found {len(found)} matches for '{kws[0]}'. Pick one.", **base)
        return VisionResult(status=VisionStatus.SUCCESS, elements=found, **base)

    async def locate(self, request: VisionRequest) -> VisionResult:
        return await asyncio.to_thread(self._locate_sync, request)
