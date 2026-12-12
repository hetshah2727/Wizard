// One timeline for the capture experience, shared by the stage animation (CaptureStage) and the
// agent hook (which delivers the report to the chat when the stage finishes), so they stay in sync.

import type { Annotation } from "./types";
import { pencilStrokesFor, type PencilStroke } from "./pencil";

export const FREEZE_MS = 1300; // freeze frame, shutter, brackets, first scan sweep
export const STROKE_MS = 1500; // stylus drawing one annotation
export const CALLOUT_MS = 650; // comment callout springs in
export const REVEAL_MS = 900; // crossfade to the baked, final screenshot
export const LEAD_MS = 350; // settle before the stylus touches down

export interface MarkStep {
  annotation: Annotation;
  index: number; // 1-based, matches the number baked into the PNG
  strokes: PencilStroke[]; // in image pixels
  drawAt: number; // ms from the start of marking
  drawMs: number;
  calloutAt: number;
}

export interface MarkPlan {
  steps: MarkStep[];
  revealAt: number;
  total: number;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function markPlan(annotations: Annotation[], width: number, height: number, firstIndex = 1, reduced = prefersReducedMotion()): MarkPlan {
  if (reduced) {
    const steps = annotations.map((a, i) => ({
      annotation: a, index: firstIndex + i, strokes: [], drawAt: 0, drawMs: 0, calloutAt: 0,
    }));
    return { steps, revealAt: 200, total: 200 + 300 };
  }
  let t = LEAD_MS;
  const steps: MarkStep[] = annotations.map((a, i) => {
    const index = firstIndex + i;
    const strokes = pencilStrokesFor(a, index, width, height);
    const drawMs = strokes.length ? STROKE_MS : 0;
    const step = { annotation: a, index, strokes, drawAt: t, drawMs, calloutAt: t + drawMs };
    t += drawMs + CALLOUT_MS;
    return step;
  });
  const revealAt = t + 250;
  return { steps, revealAt, total: revealAt + REVEAL_MS };
}
