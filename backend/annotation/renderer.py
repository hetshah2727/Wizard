"""Annotation renderer: original screenshot + annotations -> annotated PNG.

The original image is never modified; output keeps the original resolution.
Stroke widths and font sizes scale with the screenshot size so annotations
look the same on a 1366x768 tab and a 4K capture.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageDraw

from annotation.callouts import PlacedLabel, draw_callout, get_font, place_label, wrap_text
from annotation.pencil import box_strokes, draw_pencil, line_stroke, loop_stroke, seed_for
from annotation.shapes import (
    draw_arrow,
    draw_highlight,
    draw_marker,
    edge_point_towards,
    hex_to_rgb,
)

VALID_TYPES = {"circle", "rectangle", "arrow", "callout", "highlight", "marker"}


@dataclass
class RenderAnnotation:
    x1: int
    y1: int
    x2: int
    y2: int
    annotation_type: str = "rectangle"
    comment: str = ""
    element_name: str = ""
    color: str = "#EF4444"


def render_annotations(original_png: bytes, annotations: list[RenderAnnotation]) -> bytes:
    with Image.open(io.BytesIO(original_png)) as src:
        base = src.convert("RGB")
    W, H = base.size
    unit = max(1.0, min(W, H) / 900)
    stroke = max(3, round(3 * unit))
    font_size = max(14, round(17 * unit))
    font = get_font(font_size)
    title_font = get_font(font_size, bold=True)
    marker_font = get_font(max(12, round(font_size * 0.9)), bold=True)
    padding = max(6, round(8 * unit))
    line_h = round(font_size * 1.3)
    gap = max(10, round(14 * unit))
    max_label_w = min(int(W * 0.42), round(380 * unit))

    # pass 1: highlights (pixel blending) so strokes are drawn on top
    for a in annotations:
        if a.annotation_type == "highlight":
            base = draw_highlight(base, (a.x1, a.y1, a.x2, a.y2), hex_to_rgb(a.color))

    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    taken: list[PlacedLabel] = []

    for idx, a in enumerate(annotations, start=1):
        color = hex_to_rgb(a.color)
        box = (a.x1, a.y1, a.x2, a.y2)
        kind = a.annotation_type if a.annotation_type in VALID_TYPES else "rectangle"

        seed = seed_for(a.x1, a.y1, a.x2, a.y2, idx)
        # circles and boxes are drawn as coloured pencil, baked into the screenshot copy
        if kind == "circle":
            draw_pencil(overlay, [loop_stroke(box, stroke, seed)], color, stroke, seed)
        elif kind == "rectangle":
            draw_pencil(overlay, box_strokes(box, stroke, seed), color, stroke, seed)
        elif kind == "highlight":
            draw_pencil(overlay, box_strokes(box, max(2, stroke - 1), seed), color, max(2, stroke - 1), seed, 0.8)
        elif kind == "callout":
            draw.rectangle(box, outline=color + (200,), width=max(2, stroke - 1))

        # label (number + element + comment) for every annotation
        title = f"#{idx} {a.element_name}".strip() if a.element_name else f"#{idx}"
        text = a.comment.strip() or ""
        lines = wrap_text(draw, text, font, max_label_w - 2 * padding) if text else []
        title_lines = wrap_text(draw, title, title_font, max_label_w - 2 * padding, max_lines=1)
        content_w = max([draw.textlength(line, font=font) for line in lines] +
                        [draw.textlength(title_lines[0], font=title_font)])
        lw = content_w + 2 * padding
        lh = line_h * (len(lines) + 1) + 2 * padding - (line_h - font_size)
        # leave more room for circles (they extend beyond the bbox)
        grow = (a.x2 - a.x1) * 0.15 + stroke * 2 if kind == "circle" else stroke * 2
        label_box = (a.x1 - grow, a.y1 - grow, a.x2 + grow, a.y2 + grow)
        label = place_label(label_box, (lw, lh), (W, H), gap * (3 if kind == "arrow" else 1), taken)
        taken.append(label)

        label_center = ((label.x1 + label.x2) / 2, (label.y1 + label.y2) / 2)
        if kind in ("arrow", "callout"):
            start = edge_point_towards((label.x1, label.y1, label.x2, label.y2), ((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2))
            end = edge_point_towards(box, label_center)
            draw_arrow(draw, start, end, color, stroke)
        else:
            # the comment always points at its element: pencil leader ending in a dot on the mark
            start = edge_point_towards((label.x1, label.y1, label.x2, label.y2), ((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2))
            end = edge_point_towards(label_box, label_center)
            leader_w = max(2, stroke - 1)
            if abs(start[0] - end[0]) + abs(start[1] - end[1]) > 2:
                draw_pencil(overlay, [line_stroke(start, end, seed ^ 0x5bd1e995)], color, leader_w, seed, 0.85)
            dot = max(3, stroke)
            draw.ellipse((end[0] - dot, end[1] - dot, end[0] + dot, end[1] + dot), fill=color + (235,))

        draw_callout(draw, label, lines, font, color, padding, line_h, title=title_lines[0], title_font=title_font)

        if kind == "marker":
            r = max(12, round(font_size * 0.85))
            draw_marker(draw, ((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2), idx, color, r, marker_font)
        else:
            r = max(10, round(font_size * 0.7))
            cx = min(max(r + 2, a.x1), W - r - 2)
            cy = min(max(r + 2, a.y1), H - r - 2)
            draw_marker(draw, (cx, cy), idx, color, r, marker_font)

    out = Image.alpha_composite(base.convert("RGBA"), overlay).convert("RGB")
    buf = io.BytesIO()
    out.save(buf, format="PNG", compress_level=6)
    return buf.getvalue()
