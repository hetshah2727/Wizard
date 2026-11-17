"use client";

import { useState } from "react";
import { ANNOTATION_TYPES, type Annotation, type AnnotationType, type VisionElement } from "@/lib/types";
import AnnotationCanvas from "./AnnotationCanvas";

const COLORS = ["#EF4444", "#F59E0B", "#3B82F6", "#10B981", "#8B5CF6", "#EC4899"];

interface Props {
  imageUrl: string;
  width: number;
  height: number;
  annotations: Annotation[];
  onChange: (anns: Annotation[]) => void;
  suggestions?: VisionElement[];
  onAcceptSuggestion?: (s: VisionElement, index: number) => void;
}

/** Canvas editor + annotation list (edit comment/type/colour, delete). */
export default function AnnotationEditor({ imageUrl, width, height, annotations, onChange, suggestions = [], onAcceptSuggestion }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [drawType, setDrawType] = useState<AnnotationType>("rectangle");
  const [drawColor, setDrawColor] = useState(COLORS[0]);

  const patch = (i: number, p: Partial<Annotation>) => {
    const copy = annotations.slice();
    copy[i] = { ...copy[i], ...p };
    onChange(copy);
  };
  const remove = (i: number) => {
    onChange(annotations.filter((_, j) => j !== i));
    setSelected(null);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">New mark:</span>
          <select aria-label="Shape for new marks" className="input h-8! w-auto! py-0!" value={drawType} onChange={(e) => setDrawType(e.target.value as AnnotationType)}>
            {ANNOTATION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <div className="flex gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                onClick={() => setDrawColor(c)}
                className={`h-6 w-6 rounded-full border-2 transition-transform duration-200 ease-[var(--ease-spring)] hover:scale-115 active:scale-90 ${drawColor === c ? "scale-110 border-fg" : "border-surface"}`}
                style={{ background: c }}
              />
            ))}
          </div>
          <span className="text-xs text-faint">Drag on the image to add · drag a box to move · handles resize · Del removes</span>
        </div>
        <AnnotationCanvas
          imageUrl={imageUrl}
          width={width}
          height={height}
          annotations={annotations}
          onChange={onChange}
          selected={selected}
          onSelect={setSelected}
          suggestions={suggestions}
          drawType={drawType}
          drawColor={drawColor}
        />
      </div>

      <div className="space-y-3">
        {suggestions.length ? (
          <div className="rounded-lg border border-line bg-warn-soft p-3">
            <div className="label mb-2 text-warn!">Suggestions (low confidence)</div>
            <ul className="space-y-2">
              {suggestions.map((s, i) => (
                <li key={i} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    ? {i + 1}: {s.element} <span className="text-warn">({Math.round(s.confidence * 100)}%)</span>
                  </span>
                  <button className="btn-secondary btn-sm fade-up" onClick={() => onAcceptSuggestion?.(s, i)}>
                    Use
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {annotations.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong p-4 text-sm text-muted">
            No markup yet. Drag on the screenshot to mark an element.
          </p>
        ) : null}

        {annotations.map((a, i) => (
          <div
            key={i}
            onClick={() => setSelected(i)}
            className={`fade-up rounded-lg border p-3 text-sm transition duration-300 ${selected === i ? "border-accent ring-3 ring-accent/20" : "border-line hover:border-line-strong"}`}
          >
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ background: a.color }}>
                {i + 1}
              </span>
              <input
                className="input h-8!"
                placeholder="Element name (e.g. Login button)"
                aria-label={`Element name for mark ${i + 1}`}
                value={a.element_name}
                maxLength={200}
                onChange={(e) => patch(i, { element_name: e.target.value })}
              />
              <button className="btn-ghost px-2! text-danger!" onClick={() => remove(i)} aria-label={`Delete mark ${i + 1}`}>
                ✕
              </button>
            </div>
            <textarea
              className="input mt-2 h-auto! min-h-16 py-2"
              placeholder="Comment shown on the screenshot"
              aria-label={`Comment for mark ${i + 1}`}
              value={a.comment}
              maxLength={2000}
              onChange={(e) => patch(i, { comment: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label={`Shape of mark ${i + 1}`}
                className="input h-8! w-auto! py-0!"
                value={a.annotation_type}
                onChange={(e) => patch(i, { annotation_type: e.target.value as AnnotationType })}
              >
                {ANNOTATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <div className="flex gap-1">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Colour ${c}`}
                    onClick={() => patch(i, { color: c })}
                    className={`h-5 w-5 rounded-full border-2 transition-transform duration-200 ease-[var(--ease-spring)] hover:scale-115 active:scale-90 ${a.color === c ? "scale-110 border-fg" : "border-surface"}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
            <div className="mt-2 flex justify-between font-mono text-[11px] text-muted">
              <span>
                ({a.x1}, {a.y1}) → ({a.x2}, {a.y2})
              </span>
              <span>
                {a.source}
                {a.confidence !== null ? ` · ${Math.round(a.confidence * 100)}%` : ""}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function suggestionToAnnotation(s: VisionElement, color = "#EF4444"): Annotation {
  return {
    element_name: s.element,
    x1: s.bbox.x1,
    y1: s.bbox.y1,
    x2: s.bbox.x2,
    y2: s.bbox.y2,
    annotation_type: s.shape,
    comment: s.comment,
    confidence: s.confidence,
    color,
    source: s.source === "ocr" ? "ocr" : "ai",
  };
}
