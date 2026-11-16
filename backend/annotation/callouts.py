"""Comment callouts: wrapped text labels placed next to annotated elements."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

from PIL import ImageDraw, ImageFont

_FONT_CANDIDATES = [
    "segoeui.ttf", "arial.ttf",  # Windows
    "/System/Library/Fonts/Supplemental/Arial.ttf", "/Library/Fonts/Arial.ttf",  # macOS
    "DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",  # Linux
]
_BOLD_CANDIDATES = ["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf",
                    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]


@lru_cache(maxsize=32)
def get_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    for name in (_BOLD_CANDIDATES if bold else []) + _FONT_CANDIDATES:
        for candidate in (name, os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", name)):
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                continue
    return ImageFont.load_default(size=size)


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int, max_lines: int = 5) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if draw.textlength(trial, font=font) <= max_width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = lines[-1].rstrip(".") + "…"
    return lines


@dataclass
class PlacedLabel:
    x1: float
    y1: float
    x2: float
    y2: float

    def overlaps(self, other: "PlacedLabel", margin: float = 4) -> bool:
        return not (self.x2 + margin < other.x1 or other.x2 + margin < self.x1 or
                    self.y2 + margin < other.y1 or other.y2 + margin < self.y1)


def place_label(box, size: tuple[float, float], img_size: tuple[int, int], gap: float,
                taken: list[PlacedLabel]) -> PlacedLabel:
    """Try above, below, right, left of the element; avoid other labels and image edges."""
    x1, y1, x2, y2 = box
    lw, lh = size
    W, H = img_size
    candidates = [
        (x1, y1 - gap - lh),  # above, left aligned
        (x1, y2 + gap),  # below
        (x2 + gap, y1),  # right
        (x1 - gap - lw, y1),  # left
        (x2 - lw, y1 - gap - lh),  # above, right aligned
        (x2 - lw, y2 + gap),  # below, right aligned
    ]
    best = None
    for cx, cy in candidates:
        cx = min(max(4, cx), W - lw - 4)
        cy = min(max(4, cy), H - lh - 4)
        lab = PlacedLabel(cx, cy, cx + lw, cy + lh)
        covers_target = not (lab.x2 < x1 or lab.x1 > x2 or lab.y2 < y1 or lab.y1 > y2)
        collides = any(lab.overlaps(t) for t in taken)
        score = (2 if covers_target else 0) + (1 if collides else 0)
        if best is None or score < best[0]:
            best = (score, lab)
        if score == 0:
            break
    return best[1]


def draw_callout(draw: ImageDraw.ImageDraw, label: PlacedLabel, lines: list[str], font, color,
                 padding: int, line_height: int, title: str | None = None, title_font=None) -> None:
    r = max(6, padding)
    draw.rounded_rectangle((label.x1 + 3, label.y1 + 3, label.x2 + 3, label.y2 + 3), radius=r, fill=(0, 0, 0, 70))
    draw.rounded_rectangle((label.x1, label.y1, label.x2, label.y2), radius=r, fill=(17, 24, 39, 235),
                           outline=color + (255,), width=max(2, padding // 4))
    y = label.y1 + padding
    if title:
        draw.text((label.x1 + padding, y), title, font=title_font or font, fill=color + (255,))
        y += line_height
    for line in lines:
        draw.text((label.x1 + padding, y), line, font=font, fill=(255, 255, 255, 255))
        y += line_height
