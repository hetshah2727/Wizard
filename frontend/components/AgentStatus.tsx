"use client";

import type { AgentStateName } from "@/lib/types";

type Mood = "off" | "idle" | "listen" | "think" | "speak" | "confirm" | "error";

/** Plain-language copy for every agent state. */
export const STATE_META: Record<AgentStateName, { label: string; mood: Mood; busy?: boolean; step?: number }> = {
  IDLE: { label: "Starting up", mood: "think" },
  WAITING_FOR_WAKE_WORD: { label: "Listening for “Hey Visual”", mood: "idle" },
  RECORDING: { label: "Listening to you", mood: "listen", busy: true },
  TRANSCRIBING: { label: "Understanding", mood: "think", busy: true, step: 1 },
  CAPTURING_SCREEN: { label: "Capturing the tab", mood: "think", busy: true, step: 2 },
  ANALYZING_SCREEN: { label: "Finding the element", mood: "think", busy: true, step: 3 },
  ANNOTATING: { label: "Marking it up", mood: "think", busy: true, step: 4 },
  AWAITING_CONFIRMATION: { label: "Draft ready", mood: "confirm" },
  SAVING_REPORT: { label: "Saving", mood: "think", busy: true, step: 5 },
  COMPLETED: { label: "Report saved", mood: "idle" },
  ERROR: { label: "Something went wrong", mood: "error" },
};

export const STEP_COUNT = 5;

/** The agent orb: same four-bar glyph as the on-page assistant, animated per state. */
export function Orb({
  mood,
  voice = false,
  size = 48,
  speaking = false,
  level,
}: {
  mood: Mood;
  voice?: boolean;
  size?: number;
  speaking?: boolean;
  /** live mic level 0..1 — drawn as a ring that swells as you speak */
  level?: number;
}) {
  const m = speaking && mood !== "listen" ? "speak" : mood === "confirm" || mood === "error" ? "idle" : mood;
  const showLevel = level !== undefined && (m === "listen" || m === "idle");
  return (
    <span className="relative inline-grid shrink-0" style={{ width: size, height: size }}>
      {showLevel ? (
        <span
          className="orb-level"
          style={{ "--level": Math.min(1, Math.max(0, level * 2.2)).toFixed(3) } as React.CSSProperties}
          aria-hidden="true"
          data-testid="orb-level"
        />
      ) : null}
      <span className="orb h-full w-full transition-transform duration-300" data-mood={m} data-voice={voice ? "1" : "0"}>
        <span className="glyph relative z-10" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
      {mood === "confirm" || mood === "error" ? (
        <span
          key={mood}
          className={`pop absolute top-0 right-0 h-3 w-3 rounded-full border-2 border-surface ${
            mood === "error" ? "bg-danger-solid" : "bg-warn-solid"
          }`}
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
}

/** Small status pill (used in the header while a session runs on other pages). */
export default function AgentStatus({ state }: { state: AgentStateName }) {
  const meta = STATE_META[state] ?? STATE_META.IDLE;
  const dot =
    meta.mood === "listen"
      ? "bg-accent"
      : meta.mood === "error"
        ? "bg-danger-solid"
        : meta.mood === "confirm"
          ? "bg-warn-solid"
          : meta.busy || meta.mood === "think"
            ? "bg-faint animate-pulse"
            : "bg-success-solid";
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <span className="relative grid h-2.5 w-2.5 place-items-center" aria-hidden="true">
        {meta.mood === "listen" ? <span className="absolute inset-0 animate-ping rounded-full bg-accent/60" /> : null}
        <span className={`relative h-2 w-2 rounded-full transition-colors duration-300 ${dot}`} />
      </span>
      {/* label stays readable to screen readers on phones, where only the dot shows */}
      <span key={meta.label} className="fade-up sr-only sm:not-sr-only">
        {meta.label}
      </span>
    </span>
  );
}

/** Slim progress bar shown only while the agent works through a command. */
export function StepProgress({ state }: { state: AgentStateName }) {
  const meta = STATE_META[state];
  if (!meta?.step) return null;
  const pct = (meta.step / STEP_COUNT) * 100;
  return (
    <div className="fade-up" data-testid="step-progress">
      <div className="mb-1.5 flex justify-between text-xs text-faint">
        <span key={meta.label} className="slide-in-right">{meta.label}…</span>
        <span className="tabular-nums">
          Step {meta.step} of {STEP_COUNT}
        </span>
      </div>
      <div
        className="relative h-1 overflow-hidden rounded-full bg-subtle"
        role="progressbar"
        aria-label={meta.label}
        aria-valuemin={0}
        aria-valuemax={STEP_COUNT}
        aria-valuenow={meta.step}
      >
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-700 ease-[var(--ease-out)]" style={{ width: `${pct}%` }} />
        <div className="progress-indeterminate absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent" />
      </div>
    </div>
  );
}
