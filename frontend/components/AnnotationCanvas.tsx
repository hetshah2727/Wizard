"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Annotation, AnnotationType, VisionElement } from "@/lib/types";

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Drag =
  | { kind: "move"; index: number; startX: number; startY: number; orig: Annotation }
  | { kind: "resize"; index: number; handle: Handle; orig: Annotation }
  | { kind: "draw"; startX: number; startY: number; curX: number; curY: number }
  | null;

interface Props {
  imageUrl: string;
  width: number; // natural image size (annotation coordinate space)
  height: number;
  annotations: Annotation[];
  onChange?: (anns: Annotation[]) => void;
  selected: number | null;
  onSelect: (index: number | null) => void;
  suggestions?: VisionElement[];
  drawType?: AnnotationType;
  drawColor?: string;
  readOnly?: boolean;
}

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSORS: Record<Handle, string> = {
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
};

function handlePoint(a: Annotation, h: Handle): [number, number] {
  const cx = (a.x1 + a.x2) / 2;
  const cy = (a.y1 + a.y2) / 2;
  return {
    nw: [a.x1, a.y1], n: [cx, a.y1], ne: [a.x2, a.y1], e: [a.x2, cy],
    se: [a.x2, a.y2], s: [cx, a.y2], sw: [a.x1, a.y2], w: [a.x1, cy],
  }[h] as [number, number];
}

function drawArrow(ctx: CanvasRenderingContext2D, sx: number, sy: number, ex: number, ey: number, w: number) {
  const ang = Math.atan2(ey - sy, ex - sx);
  const head = Math.max(10, w * 4);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex - Math.cos(ang) * head * 0.8, ey - Math.sin(ang) * head * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - head * Math.cos(ang - Math.PI / 7), ey - head * Math.sin(ang - Math.PI / 7));
  ctx.lineTo(ex - head * Math.cos(ang + Math.PI / 7), ey - head * Math.sin(ang + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

/**
 * Canvas-based annotation preview/editor. All coordinates are in ORIGINAL
 * screenshot pixels; the canvas scales them to the displayed size. The final
 * annotated PNG is rendered server-side with Pillow on save.
 */
export default function AnnotationCanvas({
  imageUrl, width, height, annotations, onChange, selected, onSelect,
  suggestions = [], drawType = "rectangle", drawColor = "#EF4444", readOnly = false,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgError, setImgError] = useState(false);
  const [displayW, setDisplayW] = useState(0);
  const [drag, setDrag] = useState<Drag>(null);
  const [hoverCursor, setHoverCursor] = useState("default");

  const scale = displayW && width ? displayW / width : 1;
  const displayH = Math.round(height * scale);

  useEffect(() => {
    setImgError(false);
    const im = new Image();
    im.onload = () => setImg(im);
    im.onerror = () => setImgError(true);
    im.src = imageUrl;
    return () => {
      im.onload = null;
      im.onerror = null;
    };
  }, [imageUrl]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setDisplayW(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const preview = annotations;

  // ----------------------------------------------------------------- render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !displayW) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(displayW * dpr);
    canvas.height = Math.round(displayH * dpr);
    canvas.style.width = `${displayW}px`;
    canvas.style.height = `${displayH}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0); // draw in image coordinates
    ctx.clearRect(0, 0, width, height);
    if (img) ctx.drawImage(img, 0, 0, width, height);
    else {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(0, 0, width, height);
    }
    const lw = Math.max(2, 2.5 / scale);
    const fontPx = Math.max(11, 13 / scale);

    suggestions.forEach((s, i) => {
      ctx.save();
      ctx.setLineDash([8 / scale, 6 / scale]);
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = lw;
      ctx.strokeRect(s.bbox.x1, s.bbox.y1, s.bbox.x2 - s.bbox.x1, s.bbox.y2 - s.bbox.y1);
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(15,23,42,0.75)";
      const label = `? ${i + 1}: ${s.element} (${Math.round(s.confidence * 100)}%)`;
      ctx.font = `${fontPx}px system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      ctx.fillRect(s.bbox.x1, s.bbox.y1 - fontPx * 1.6, tw + fontPx, fontPx * 1.6);
      ctx.fillStyle = "#fff";
      ctx.fillText(label, s.bbox.x1 + fontPx / 2, s.bbox.y1 - fontPx * 0.45);
      ctx.restore();
    });

    preview.forEach((a, i) => {
      const w = a.x2 - a.x1;
      const h = a.y2 - a.y1;
      ctx.save();
      ctx.strokeStyle = a.color;
      ctx.fillStyle = a.color;
      ctx.lineWidth = lw;
      switch (a.annotation_type) {
        case "circle": {
          ctx.beginPath();
          ctx.ellipse(a.x1 + w / 2, a.y1 + h / 2, (w / 2) * 1.3 + lw * 2, (h / 2) * 1.3 + lw * 2, 0, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case "highlight": {
          ctx.globalAlpha = 0.28;
          ctx.fillRect(a.x1, a.y1, w, h);
          ctx.globalAlpha = 1;
          ctx.strokeRect(a.x1, a.y1, w, h);
          break;
        }
        case "arrow": {
          ctx.strokeRect(a.x1, a.y1, w, h);
          const sx = Math.max(0, a.x1 - 60 / scale);
          const sy = Math.max(0, a.y1 - 60 / scale);
          drawArrow(ctx, sx, sy, a.x1, a.y1, lw);
          break;
        }
        case "callout":
          ctx.setLineDash([6 / scale, 4 / scale]);
          ctx.strokeRect(a.x1, a.y1, w, h);
          ctx.setLineDash([]);
          break;
        case "marker":
          ctx.globalAlpha = 0.6;
          ctx.strokeRect(a.x1, a.y1, w, h);
          ctx.globalAlpha = 1;
          break;
        default:
          ctx.strokeRect(a.x1 - lw, a.y1 - lw, w + 2 * lw, h + 2 * lw);
      }
      // numbered badge
      const r = Math.max(9, 11 / scale);
      const bx = a.annotation_type === "marker" ? a.x1 + w / 2 : a.x1;
      const by = a.annotation_type === "marker" ? a.y1 + h / 2 : a.y1;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${r * 1.1}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), bx, by + 0.5);
      // comment label preview
      if (a.comment) {
        ctx.font = `${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        const txt = a.comment.length > 60 ? a.comment.slice(0, 57) + "…" : a.comment;
        const tw = ctx.measureText(txt).width;
        const ly = a.y1 - r - fontPx * 1.9 > 0 ? a.y1 - r - fontPx * 1.9 : a.y2 + r;
        ctx.fillStyle = "rgba(17,24,39,0.9)";
        ctx.fillRect(a.x1, ly, tw + fontPx, fontPx * 1.7);
        ctx.fillStyle = "#fff";
        ctx.fillText(txt, a.x1 + fontPx / 2, ly + fontPx * 1.2);
      }
      if (i === selected && !readOnly) {
        ctx.setLineDash([5 / scale, 4 / scale]);
        ctx.strokeStyle = "#0ea5e9";
        ctx.lineWidth = 1.5 / scale;
        ctx.strokeRect(a.x1, a.y1, w, h);
        ctx.setLineDash([]);
        const hs = 5 / scale;
        HANDLES.forEach((hd) => {
          const [hx, hy] = handlePoint(a, hd);
          ctx.fillStyle = "#fff";
          ctx.strokeStyle = "#0ea5e9";
          ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
          ctx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
        });
      }
      ctx.restore();
    });

    if (drag?.kind === "draw") {
      ctx.save();
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = lw;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.strokeRect(
        Math.min(drag.startX, drag.curX), Math.min(drag.startY, drag.curY),
        Math.abs(drag.curX - drag.startX), Math.abs(drag.curY - drag.startY),
      );
      ctx.restore();
    }
  }, [img, displayW, displayH, scale, width, height, preview, suggestions, selected, drag, readOnly, drawColor]);

  // ----------------------------------------------------------------- interaction
  const toImage = useCallback(
    (e: React.PointerEvent) => {
      const rect = canvasRef.current!.getBoundingClientRect();
      const x = Math.min(width, Math.max(0, (e.clientX - rect.left) / scale));
      const y = Math.min(height, Math.max(0, (e.clientY - rect.top) / scale));
      return [x, y] as const;
    },
    [scale, width, height],
  );

  const hitHandle = (x: number, y: number): Handle | null => {
    if (selected === null || !annotations[selected]) return null;
    const tol = 8 / scale;
    for (const h of HANDLES) {
      const [hx, hy] = handlePoint(annotations[selected], h);
      if (Math.abs(x - hx) <= tol && Math.abs(y - hy) <= tol) return h;
    }
    return null;
  };

  const hitBox = (x: number, y: number): number | null => {
    const tol = 4 / scale;
    for (let i = annotations.length - 1; i >= 0; i--) {
      const a = annotations[i];
      if (x >= a.x1 - tol && x <= a.x2 + tol && y >= a.y1 - tol && y <= a.y2 + tol) return i;
    }
    return null;
  };

  const update = (index: number, next: Annotation) => {
    if (!onChange) return;
    const copy = annotations.slice();
    copy[index] = next;
    onChange(copy);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (readOnly || e.button !== 0) return;
    canvasRef.current?.setPointerCapture(e.pointerId);
    canvasRef.current?.focus();
    const [x, y] = toImage(e);
    const h = hitHandle(x, y);
    if (h !== null && selected !== null) {
      setDrag({ kind: "resize", index: selected, handle: h, orig: annotations[selected] });
      return;
    }
    const idx = hitBox(x, y);
    if (idx !== null) {
      onSelect(idx);
      setDrag({ kind: "move", index: idx, startX: x, startY: y, orig: annotations[idx] });
      return;
    }
    onSelect(null);
    setDrag({ kind: "draw", startX: x, startY: y, curX: x, curY: y });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const [x, y] = toImage(e);
    if (!drag) {
      if (readOnly) return;
      const h = hitHandle(x, y);
      setHoverCursor(h ? CURSORS[h] : hitBox(x, y) !== null ? "move" : "crosshair");
      return;
    }
    if (drag.kind === "draw") {
      setDrag({ ...drag, curX: x, curY: y });
    } else if (drag.kind === "move") {
      const o = drag.orig;
      const w = o.x2 - o.x1;
      const h = o.y2 - o.y1;
      const nx = Math.min(width - w, Math.max(0, o.x1 + (x - drag.startX)));
      const ny = Math.min(height - h, Math.max(0, o.y1 + (y - drag.startY)));
      update(drag.index, { ...o, x1: Math.round(nx), y1: Math.round(ny), x2: Math.round(nx + w), y2: Math.round(ny + h) });
    } else if (drag.kind === "resize") {
      const o = { ...drag.orig };
      if (drag.handle.includes("w")) o.x1 = Math.round(x);
      if (drag.handle.includes("e")) o.x2 = Math.round(x);
      if (drag.handle.includes("n")) o.y1 = Math.round(y);
      if (drag.handle.includes("s")) o.y2 = Math.round(y);
      const fixed = {
        ...o,
        x1: Math.min(o.x1, o.x2), x2: Math.max(o.x1, o.x2),
        y1: Math.min(o.y1, o.y2), y2: Math.max(o.y1, o.y2),
      };
      if (fixed.x2 - fixed.x1 >= 4 && fixed.y2 - fixed.y1 >= 4) update(drag.index, fixed);
    }
  };

  const onPointerUp = () => {
    if (drag?.kind === "draw" && onChange) {
      const x1 = Math.round(Math.min(drag.startX, drag.curX));
      const y1 = Math.round(Math.min(drag.startY, drag.curY));
      const x2 = Math.round(Math.max(drag.startX, drag.curX));
      const y2 = Math.round(Math.max(drag.startY, drag.curY));
      if (x2 - x1 >= 6 && y2 - y1 >= 6) {
        const next: Annotation = {
          element_name: "", x1, y1, x2, y2, annotation_type: drawType, comment: "",
          confidence: null, color: drawColor, source: "manual",
        };
        onChange([...annotations, next]);
        onSelect(annotations.length);
      }
    }
    setDrag(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (readOnly || selected === null || !onChange) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onChange(annotations.filter((_, i) => i !== selected));
      onSelect(null);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const a = annotations[selected];
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      update(selected, { ...a, x1: a.x1 + dx, x2: a.x2 + dx, y1: a.y1 + dy, y2: a.y2 + dy });
    } else if (e.key === "Escape") {
      onSelect(null);
    }
  };

  return (
    <div ref={wrapRef} className="relative w-full select-none">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className="fade-in block rounded-2xl border border-line outline-none transition-shadow focus-visible:ring-3 focus-visible:ring-accent"
        style={{ cursor: readOnly ? "default" : drag?.kind === "move" ? "grabbing" : hoverCursor, touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={onKeyDown}
        aria-label="Annotation editor. Drag on empty space to add a box; select a box to move or resize it; Delete removes it."
      />
      {imgError ? (
        <div className="absolute inset-0 grid place-items-center text-sm text-danger">Could not load screenshot.</div>
      ) : null}
    </div>
  );
}
