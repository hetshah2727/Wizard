"""Local, deterministic refinement of AI bounding boxes.

Vision models localise UI elements well on average but not reliably: the same screenshot and
prompt can return a box that is a little loose, or one that is shifted onto a neighbouring
area. Two cheap local checks run after every vision call (no extra cloud calls):

1. **Text anchor** – most UI elements are named after text that is visible on screen
   ("Total Invoiced card", "Save button"). We OCR the screenshot (tesseract, ~0.5 s) and look
   for the element's name. If the AI box does not contain that text, the box is moved onto
   the UI rectangle around the text whose size best matches what the AI asked for.
2. **Edge snapping** – the box is snapped onto the closest real UI rectangle (card, button,
   input, panel) found with OpenCV, so marks hug the element instead of floating near it.

Both steps only ever move a box onto something that is really in the screenshot; if nothing
plausible is found the AI box is kept unchanged.
"""

from __future__ import annotations

import logging
import math
import re
import shutil
import subprocess
from dataclasses import dataclass
from difflib import SequenceMatcher

import cv2
import numpy as np

from intelligence.schemas import BBox, VisionElement

logger = logging.getLogger(__name__)

Box = tuple[int, int, int, int]  # x1, y1, x2, y2

# words in an element name that describe the kind of element, not its visible text
_KIND_WORDS = {
    "card", "cards", "button", "btn", "link", "icon", "section", "panel", "box", "tile", "widget",
    "field", "input", "label", "title", "heading", "header", "text", "tab", "menu", "item", "row",
    "column", "table", "chart", "graph", "image", "logo", "badge", "chip", "dropdown", "select",
    "checkbox", "toggle", "area", "container", "bar", "nav", "navigation", "sidebar", "footer",
    "modal", "dialog", "form", "list", "value", "amount", "number", "stat", "the", "a", "an", "of",
    "and", "for", "in", "on", "with", "to", "top", "bottom", "left", "right", "main", "page",
}


@dataclass
class Word:
    text: str
    box: Box


# --------------------------------------------------------------------------- geometry helpers
def _area(b: Box) -> int:
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def iou(a: Box, b: Box) -> float:
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x2 - x1) * max(0, y2 - y1)
    union = _area(a) + _area(b) - inter
    return inter / union if union else 0.0


def _contains(outer: Box, inner: Box, slack: int = 2) -> bool:
    return (outer[0] <= inner[0] + slack and outer[1] <= inner[1] + slack
            and outer[2] >= inner[2] - slack and outer[3] >= inner[3] - slack)


def _centre(b: Box) -> tuple[float, float]:
    return (b[0] + b[2]) / 2, (b[1] + b[3]) / 2


def _size_distance(a: Box, b: Box) -> float:
    """How different two boxes are in size (0 = same width and height)."""
    wa, ha, wb, hb = (max(1, a[2] - a[0]), max(1, a[3] - a[1]), max(1, b[2] - b[0]), max(1, b[3] - b[1]))
    return abs(math.log(wa / wb)) + abs(math.log(ha / hb))


# --------------------------------------------------------------------------- UI rectangles
def detect_rects(image: np.ndarray, max_side: int = 1600) -> list[Box]:
    """Rectangular UI regions (cards, buttons, inputs, panels) in full-resolution pixels."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    H, W = gray.shape[:2]
    scale = min(1.0, max_side / max(H, W))
    small = cv2.resize(gray, (round(W * scale), round(H * scale)), interpolation=cv2.INTER_AREA) if scale < 1 else gray
    h, w = small.shape[:2]
    # low thresholds: cards are often separated from the page only by a faint border/shadow
    edges = cv2.Canny(small, 12, 40)
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    rects: list[Box] = []
    min_side = 8
    for c in contours:
        x, y, cw, ch = cv2.boundingRect(c)
        if cw < min_side or ch < min_side or cw * ch > 0.92 * w * h:
            continue
        # keep shapes that really are rectangles: contour fills most of its bounding box outline
        perim = cv2.arcLength(c, True)
        if perim < 1.4 * (cw + ch):  # an open fragment (a single line, a text stroke)
            continue
        rects.append((x, y, x + cw, y + ch))
    inv = 1 / scale
    out = [(round(a * inv), round(b * inv), round(c * inv), round(d * inv)) for a, b, c, d in rects]
    return _dedupe(out)


def _dedupe(rects: list[Box], thr: float = 0.9) -> list[Box]:
    rects = sorted(set(rects), key=_area, reverse=True)
    kept: list[Box] = []
    for r in rects:
        if all(iou(r, k) < thr for k in kept):
            kept.append(r)
    return kept


# --------------------------------------------------------------------------- OCR
def ocr_available() -> bool:
    return shutil.which("tesseract") is not None


def ocr_words(png_bytes: bytes, timeout: float = 8.0) -> list[Word]:
    """Words on screen with pixel boxes (tesseract TSV). Empty list if OCR is unavailable."""
    if not ocr_available():
        return []
    try:
        proc = subprocess.run(["tesseract", "stdin", "stdout", "--psm", "11", "tsv"], input=png_bytes,
                              capture_output=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        logger.warning("OCR failed: %s", exc)
        return []
    words: list[Word] = []
    for line in proc.stdout.decode("utf-8", "replace").splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) < 12 or not cols[11].strip():
            continue
        try:
            conf = float(cols[10])
            x, y, w, h = (int(v) for v in cols[6:10])
        except ValueError:
            continue
        text = re.sub(r"[^a-z0-9$₹€£%.,]+", "", cols[11].lower())
        if conf < 55 or not text:
            continue
        words.append(Word(text, (x, y, x + w, y + h)))
    return words


def _keywords(name: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9$₹€£%.,]+", name.lower()) if w not in _KIND_WORDS]


def find_anchor(name: str, words: list[Word], near: Box | None = None) -> Box | None:
    """Box of the on-screen text that the element name refers to (all keywords, on one line)."""
    keys = _keywords(name)
    if not keys or not words:
        return None
    best: tuple[float, Box] | None = None
    for i, first in enumerate(words):
        if SequenceMatcher(None, keys[0], first.text).ratio() < 0.8:
            continue
        box, matched, j = first.box, 1, i + 1
        line_h = first.box[3] - first.box[1]
        for k in keys[1:]:
            # following keywords must be the next words on the same line
            if j >= len(words):
                break
            w = words[j]
            same_line = abs(w.box[1] - first.box[1]) < line_h and 0 <= w.box[0] - box[2] < 3 * line_h
            if not same_line or SequenceMatcher(None, k, w.text).ratio() < 0.8:
                break
            box = (box[0], min(box[1], w.box[1]), w.box[2], max(box[3], w.box[3]))
            matched, j = matched + 1, j + 1
        if matched < len(keys):
            continue
        dist = 0.0
        if near is not None:
            (ax, ay), (bx, by) = _centre(box), _centre(near)
            dist = math.hypot(ax - bx, ay - by)
        if best is None or dist < best[0]:
            best = (dist, box)
    return best[1] if best else None


# --------------------------------------------------------------------------- refinement
def _relocate(ai: Box, anchor: Box, rects: list[Box], W: int, H: int) -> Box:
    """Move a misplaced AI box onto the UI element around ``anchor`` (the element's own text)."""
    anchor_area = max(1, _area(anchor))
    containers = [r for r in rects if _contains(r, anchor) and _area(r) >= 1.6 * anchor_area]
    if containers:
        return min(containers, key=lambda r: _size_distance(r, ai))
    # no visible container: keep the AI box's size, centred on the text
    ax, ay = _centre(anchor)
    w, h = ai[2] - ai[0], ai[3] - ai[1]
    x1 = int(min(max(0, ax - w / 2), max(0, W - w)))
    y1 = int(min(max(0, ay - h / 2), max(0, H - h)))
    return x1, y1, x1 + w, y1 + h


def _snap(box: Box, rects: list[Box], min_iou: float = 0.55) -> Box:
    best = max(rects, key=lambda r: iou(r, box), default=None)
    if best is not None and iou(best, box) >= min_iou:
        return best
    return box


def refine_box(name: str, ai: Box, rects: list[Box], words: list[Word], W: int, H: int) -> tuple[Box, str]:
    """Returns (box, how) where how is 'kept', 'snapped' or 'relocated'."""
    anchor = find_anchor(name, words, near=ai)
    holds_anchor = anchor is not None and _contains(ai, anchor, slack=max(4, (anchor[3] - anchor[1]) // 2))
    if anchor is not None and not holds_anchor:
        target = _relocate(ai, anchor, rects, W, H)
        # only when the AI box is mostly outside that element: a box *inside* it (e.g. "the total
        # invoiced amount" inside the Total Invoiced card) is a part of it, not a misplacement
        if _inside_fraction(ai, target) < 0.5:
            return target, "relocated"
    snapped = _snap(ai, rects)
    if holds_anchor and not _contains(snapped, anchor, slack=4):
        return ai, "kept"  # never snap away from the element's own text
    return snapped, "snapped" if snapped != ai else "kept"


def _inside_fraction(box: Box, outer: Box) -> float:
    x1, y1, x2, y2 = max(box[0], outer[0]), max(box[1], outer[1]), min(box[2], outer[2]), min(box[3], outer[3])
    return max(0, x2 - x1) * max(0, y2 - y1) / max(1, _area(box))


def refine_elements(elements: list[VisionElement], png_bytes: bytes, words: list[Word] | None = None
                    ) -> list[VisionElement]:
    """Refine every element's bbox in place-safe fashion (returns new elements)."""
    if not elements:
        return elements
    img = cv2.imdecode(np.frombuffer(png_bytes, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return elements
    H, W = img.shape[:2]
    rects = detect_rects(img)
    if words is None:
        words = ocr_words(png_bytes)
    out: list[VisionElement] = []
    for e in elements:
        ai = (e.bbox.x1, e.bbox.y1, e.bbox.x2, e.bbox.y2)
        box, how = refine_box(e.element, ai, rects, words, W, H)
        if how != "kept":
            logger.info("refined %r: %s %s -> %s", e.element, how, ai, box)
        out.append(e.model_copy(update={"bbox": BBox(x1=box[0], y1=box[1], x2=box[2], y2=box[3]).clamp(W, H)}))
    return out
