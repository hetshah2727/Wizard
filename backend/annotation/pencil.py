"""Coloured-pencil strokes: hand-drawn loops and freehand outlines baked into the screenshot.

Geometry is deterministic (seeded from the annotation box) and mirrored 1:1 in
``frontend/lib/pencil.ts`` and the browser extension, so the draw-on animation
shown in the chat traces exactly the stroke that ends up in the PNG.

A stroke is a list of ``(x, y, pressure)`` points. Rendering lays down a few
slightly offset strands with anti-aliasing, tapers them by pressure and
multiplies by a paper-grain texture, which is what makes it read as pencil
rather than a vector line.
"""

from __future__ import annotations

import math

import cv2
import numpy as np
from PIL import Image

Stroke = list[tuple[float, float, float]]

_U32 = 0xFFFFFFFF


def seed_for(x1: int, y1: int, x2: int, y2: int, index: int = 0) -> int:
    """Same hash as the TypeScript port (32-bit XOR of products)."""
    return ((int(x1) * 73856093) ^ (int(y1) * 19349663) ^ (int(x2) * 83492791)
            ^ (int(y2) * 2654435761) ^ (int(index) * 97)) & _U32


def mulberry32(seed: int):
    """Tiny 32-bit PRNG with bit-identical output to the JS version."""
    state = seed & _U32

    def _imul(a: int, b: int) -> int:
        return (a * b) & _U32

    def rand() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & _U32
        t = state
        t = _imul(t ^ (t >> 15), t | 1)
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & _U32
        t &= _U32
        return ((t ^ (t >> 14)) & _U32) / 4294967296

    return rand


def _taper(t: float, head: float = 0.07, tail: float = 0.12) -> float:
    p = min(1.0, t / head if head else 1.0, (1 - t) / tail if tail else 1.0)
    return max(0.0, p) ** 0.6


def ellipse_axes(box, stroke: int) -> tuple[float, float, float, float]:
    """Centre and radii of a loop that comfortably encloses the box (matches the old circle)."""
    x1, y1, x2, y2 = box
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    rx = (x2 - x1) / 2 * 1.30 + stroke * 2
    ry = (y2 - y1) / 2 * 1.30 + stroke * 2
    ry = max(ry, rx * 0.35) if rx > ry else ry
    rx = max(rx, ry * 0.35) if ry > rx else rx
    return cx, cy, rx, ry


def loop_stroke(box, stroke: int, seed: int) -> Stroke:
    """A single hand-drawn loop: starts upper-left, goes round ~1.1 turns, ends just outside its start."""
    rnd = mulberry32(seed)
    cx, cy, rx, ry = ellipse_axes(box, stroke)
    tilt = (rnd() - 0.5) * 0.12
    start = -math.pi * 0.62 + (rnd() - 0.5) * 0.5
    sweep = 2 * math.pi + 0.35 + rnd() * 0.3
    ph1, ph2 = rnd() * 2 * math.pi, rnd() * 2 * math.pi
    wob1, wob2 = 0.035 + rnd() * 0.025, 0.014 + rnd() * 0.012
    spread = min(0.22, stroke * 4.0 / max(1.0, (rx + ry) / 2))
    n = int(min(420, max(56, sweep * max(rx, ry) / 4)))
    ct, st = math.cos(tilt), math.sin(tilt)
    pts: Stroke = []
    for i in range(n + 1):
        t = i / n
        a = start + sweep * t
        k = 1 + wob1 * math.sin(a + ph1) + wob2 * math.sin(2 * a + ph2) + spread * (t - 0.5)
        ex, ey = rx * k * math.cos(a), ry * k * math.sin(a)
        pts.append((cx + ex * ct - ey * st, cy + ex * st + ey * ct, _taper(t)))
    return pts


def _side(ax, ay, bx, by, bow, n) -> Stroke:
    """Slightly bowed line (quadratic curve) from A to B."""
    mx, my = (ax + bx) / 2, (ay + by) / 2
    length = math.hypot(bx - ax, by - ay) or 1.0
    nx, ny = -(by - ay) / length, (bx - ax) / length
    qx, qy = mx + nx * bow, my + ny * bow
    pts: Stroke = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        pts.append((u * u * ax + 2 * u * t * qx + t * t * bx,
                    u * u * ay + 2 * u * t * qy + t * t * by, _taper(t, 0.05, 0.08)))
    return pts


def box_strokes(box, stroke: int, seed: int) -> list[Stroke]:
    """Freehand outline: four separate sides that overshoot at the corners, like a quick sketch."""
    rnd = mulberry32(seed)
    pad = stroke * 1.5
    x1, y1, x2, y2 = box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad
    w, h = x2 - x1, y2 - y1
    jit = stroke * 0.9

    def j() -> float:
        return (rnd() - 0.5) * 2 * jit

    def over(length: float) -> float:
        return stroke * 1.5 + length * (0.02 + rnd() * 0.03)

    sides = [
        (x1 - over(w) * 0.4, y1 + j(), x2 + over(w), y1 + j(), w),  # top, left -> right
        (x2 + j(), y1 - over(h) * 0.4, x2 + j(), y2 + over(h), h),  # right, top -> bottom
        (x2 + over(w) * 0.4, y2 + j(), x1 - over(w), y2 + j(), w),  # bottom, right -> left
        (x1 + j(), y2 + over(h) * 0.4, x1 + j(), y1 - over(h), h),  # left, bottom -> top
    ]
    out: list[Stroke] = []
    for ax, ay, bx, by, length in sides:
        bow = (rnd() - 0.5) * min(0.04 * length, stroke * 4)
        out.append(_side(ax, ay, bx, by, bow, int(min(160, max(16, length / 6)))))
    return out


def line_stroke(start, end, seed: int) -> Stroke:
    rnd = mulberry32(seed)
    length = math.hypot(end[0] - start[0], end[1] - start[1])
    return _side(start[0], start[1], end[0], end[1], (rnd() - 0.5) * min(12.0, length * 0.05),
                 int(min(120, max(8, length / 6))))


# ------------------------------------------------------------------ rendering
def draw_pencil(overlay: Image.Image, strokes: list[Stroke], color, stroke: int, seed: int,
                opacity: float = 0.92) -> None:
    """Composite pencil strokes onto an RGBA overlay, in place."""
    W, H = overlay.size
    pts = [p for s in strokes for p in s]
    if not pts:
        return
    margin = stroke * 3 + 4
    rx0 = max(0, int(min(p[0] for p in pts) - margin))
    ry0 = max(0, int(min(p[1] for p in pts) - margin))
    rx1 = min(W, int(max(p[0] for p in pts) + margin) + 1)
    ry1 = min(H, int(max(p[1] for p in pts) + margin) + 1)
    if rx1 <= rx0 or ry1 <= ry0:
        return
    rw, rh = rx1 - rx0, ry1 - ry0
    rng = np.random.default_rng(seed)
    mask = np.zeros((rh, rw), np.float32)

    # three strands: a firm core and two lighter, thinner passes either side
    strands = ((0.0, 0.62, 0.95), (-0.42, 0.42, 0.55), (0.45, 0.36, 0.45))
    SH = 16  # cv2 sub-pixel shift (4 bits)
    for s_i, (offset, wfac, strength) in enumerate(strands):
        thick = max(1, round(stroke * wfac * 1.15))
        layer = np.zeros((rh, rw), np.uint8)
        for stroke_pts in strokes:
            if len(stroke_pts) < 2:
                continue
            drift = rng.normal(0, 0.25, 4)
            for i in range(len(stroke_pts) - 1):
                (ax, ay, pa), (bx, by, pb) = stroke_pts[i], stroke_pts[i + 1]
                dx, dy = bx - ax, by - ay
                seg = math.hypot(dx, dy) or 1.0
                nx, ny = -dy / seg, dx / seg
                t = i / len(stroke_pts)
                off = stroke * (offset + drift[0] * math.sin(t * 6.3 + drift[1] * 3)
                                + drift[2] * 0.4 * math.sin(t * 17 + drift[3] * 3))
                p = (pa + pb) / 2
                if p <= 0.02:
                    continue
                val = int(255 * min(1.0, p * strength))
                a = (round((ax + nx * off - rx0) * SH), round((ay + ny * off - ry0) * SH))
                b = (round((bx + nx * off - rx0) * SH), round((by + ny * off - ry0) * SH))
                cv2.line(layer, a, b, val, thick, cv2.LINE_AA, shift=4)
        mask += layer.astype(np.float32) / 255.0 * (1.0 if s_i == 0 else 0.7)

    # paper grain: fine noise plus faint diagonal streaks, so the stroke breaks up like wax on paper
    grain = rng.random((rh, rw), dtype=np.float32)
    grain = cv2.GaussianBlur(grain, (0, 0), 0.7)
    yy, xx = np.mgrid[0:rh, 0:rw].astype(np.float32)
    streak = 0.5 + 0.5 * np.sin((xx + yy) * 0.9 + rng.random() * 6.28)
    grain = np.clip(0.35 + grain * 0.9 + streak * 0.12, 0, 1)
    alpha = np.clip(mask, 0, 1) * grain * opacity

    rgba = np.zeros((rh, rw, 4), np.uint8)
    r, g, b = color
    # pencil pigment reads a touch darker where it is laid on heavily
    dark = 1 - 0.18 * np.clip(mask - 0.6, 0, 1)
    rgba[..., 0] = (r * dark).astype(np.uint8)
    rgba[..., 1] = (g * dark).astype(np.uint8)
    rgba[..., 2] = (b * dark).astype(np.uint8)
    rgba[..., 3] = (alpha * 255).astype(np.uint8)
    overlay.alpha_composite(Image.fromarray(rgba, "RGBA"), dest=(rx0, ry0))
