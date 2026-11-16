"""Primitive annotation shapes drawn with Pillow (and OpenCV for blending)."""

from __future__ import annotations

import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def hex_to_rgb(color: str, default=(239, 68, 68)) -> tuple[int, int, int]:
    c = (color or "").lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    try:
        return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    except (ValueError, IndexError):
        return default


def draw_rectangle(draw: ImageDraw.ImageDraw, box, color, width: int) -> None:
    x1, y1, x2, y2 = box
    pad = width
    r = max(4, width * 2)
    draw.rounded_rectangle((x1 - pad, y1 - pad, x2 + pad, y2 + pad), radius=r, outline=color + (255,), width=width)


def draw_circle(draw: ImageDraw.ImageDraw, box, color, width: int, img_size) -> None:
    """Ellipse that circumscribes the bounding box (√2 factor + padding)."""
    x1, y1, x2, y2 = box
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    rx = (x2 - x1) / 2 * 1.30 + width * 2
    ry = (y2 - y1) / 2 * 1.30 + width * 2
    # keep very flat ellipses readable
    ry = max(ry, rx * 0.35) if rx > ry else ry
    rx = max(rx, ry * 0.35) if ry > rx else rx
    W, H = img_size
    bbox = (max(-rx, cx - rx), max(-ry, cy - ry), min(W + rx, cx + rx), min(H + ry, cy + ry))
    draw.ellipse(bbox, outline=color + (255,), width=width)


def draw_highlight(base: Image.Image, box, color, alpha: float = 0.28) -> Image.Image:
    """Translucent fill using OpenCV alpha blending (keeps the rest pixel-exact)."""
    x1, y1, x2, y2 = (int(v) for v in box)
    arr = np.array(base.convert("RGB"))
    roi = arr[y1:y2, x1:x2]
    if roi.size == 0:
        return base
    overlay = np.empty_like(roi)
    overlay[:] = color
    arr[y1:y2, x1:x2] = cv2.addWeighted(overlay, alpha, roi, 1 - alpha, 0)
    out = Image.fromarray(arr)
    return out.convert(base.mode) if base.mode != "RGB" else out


def draw_dashed_rect(draw: ImageDraw.ImageDraw, box, color, width: int, dash: int) -> None:
    x1, y1, x2, y2 = box
    for (ax, ay, bx, by) in ((x1, y1, x2, y1), (x2, y1, x2, y2), (x2, y2, x1, y2), (x1, y2, x1, y1)):
        length = math.hypot(bx - ax, by - ay)
        n = max(1, int(length // (dash * 2)))
        for i in range(n + 1):
            s = i * 2 * dash / max(length, 1)
            e = min(1.0, s + dash / max(length, 1))
            if s >= 1:
                break
            draw.line((ax + (bx - ax) * s, ay + (by - ay) * s, ax + (bx - ax) * e, ay + (by - ay) * e),
                      fill=color + (255,), width=width)


def draw_arrow(draw: ImageDraw.ImageDraw, start, end, color, width: int) -> None:
    sx, sy = start
    ex, ey = end
    angle = math.atan2(ey - sy, ex - sx)
    head = max(12, width * 5)
    # shorten the shaft so it does not poke through the arrow head
    shaft_end = (ex - math.cos(angle) * head * 0.8, ey - math.sin(angle) * head * 0.8)
    draw.line((sx, sy, *shaft_end), fill=color + (255,), width=width)
    left = (ex - head * math.cos(angle - math.pi / 7), ey - head * math.sin(angle - math.pi / 7))
    right = (ex - head * math.cos(angle + math.pi / 7), ey - head * math.sin(angle + math.pi / 7))
    draw.polygon([(ex, ey), left, right], fill=color + (255,))


def draw_marker(draw: ImageDraw.ImageDraw, center, number: int, color, radius: int,
                font: ImageFont.FreeTypeFont) -> None:
    cx, cy = center
    draw.ellipse((cx - radius - 2, cy - radius - 2, cx + radius + 2, cy + radius + 2), fill=(255, 255, 255, 255))
    draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=color + (255,))
    text = str(number)
    l, t, r, b = draw.textbbox((0, 0), text, font=font)
    draw.text((cx - (r - l) / 2 - l, cy - (b - t) / 2 - t), text, font=font, fill=(255, 255, 255, 255))


def edge_point_towards(box, point) -> tuple[float, float]:
    """Point on the bbox border on the segment from its centre towards `point`."""
    x1, y1, x2, y2 = box
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    dx, dy = point[0] - cx, point[1] - cy
    if dx == 0 and dy == 0:
        return cx, y1
    hw, hh = max(1, (x2 - x1) / 2), max(1, (y2 - y1) / 2)
    t = min(hw / abs(dx) if dx else math.inf, hh / abs(dy) if dy else math.inf)
    return cx + dx * t, cy + dy * t
