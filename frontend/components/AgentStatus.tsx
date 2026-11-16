"use client";

import type { AgentStateName } from "@/lib/types";

export const STATE_META: Record<AgentStateName, { label: string; dot: string; chip: string; busy?: boolean }> = {
  IDLE: { label: "Idle", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-700" },
  WAITING_FOR_WAKE_WORD: { label: "Waiting for wake word", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" },
  RECORDING: { label: "Recording", dot: "bg-red-500", chip: "bg-red-50 text-red-700", busy: true },
  TRANSCRIBING: { label: "Transcribing", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800", busy: true },
  CAPTURING_SCREEN: { label: "Capturing screen", dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700", busy: true },
  ANALYZING_SCREEN: { label: "Analyzing screen", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700", busy: true },
  ANNOTATING: { label: "Annotating", dot: "bg-indigo-500", chip: "bg-indigo-50 text-indigo-700", busy: true },
  AWAITING_CONFIRMATION: { label: "Awaiting confirmation", dot: "bg-orange-500", chip: "bg-orange-50 text-orange-700" },
  SAVING_REPORT: { label: "Saving report", dot: "bg-indigo-500", chip: "bg-indigo-50 text-indigo-700", busy: true },
  COMPLETED: { label: "Completed", dot: "bg-emerald-600", chip: "bg-emerald-50 text-emerald-800" },
  ERROR: { label: "Error", dot: "bg-red-600", chip: "bg-red-50 text-red-700" },
};

export const PIPELINE: AgentStateName[] = [
  "WAITING_FOR_WAKE_WORD",
  "RECORDING",
  "TRANSCRIBING",
  "CAPTURING_SCREEN",
  "ANALYZING_SCREEN",
  "ANNOTATING",
  "AWAITING_CONFIRMATION",
  "SAVING_REPORT",
  "COMPLETED",
];

export default function AgentStatus({
  state,
  detail,
  compact = false,
}: {
  state: AgentStateName;
  detail?: string;
  compact?: boolean;
}) {
  const meta = STATE_META[state] ?? STATE_META.IDLE;
  return (
    <div className={compact ? "flex items-center" : "flex flex-col gap-1"}>
      <span
        className={`inline-flex w-fit items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold ${meta.chip}`}
        role="status"
        aria-live="polite"
      >
        <span className="relative flex h-2 w-2">
          {meta.busy || state === "WAITING_FOR_WAKE_WORD" ? (
            <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${meta.dot}`} />
          ) : null}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${meta.dot}`} />
        </span>
        {meta.label}
      </span>
      {!compact && detail ? <span className="text-sm text-slate-600">{detail}</span> : null}
    </div>
  );
}

/** Horizontal pipeline indicator showing where the agent currently is. */
export function PipelineSteps({ state }: { state: AgentStateName }) {
  const idx = PIPELINE.indexOf(state);
  const steps = PIPELINE.slice(1, 8);
  return (
    <ol className="flex flex-wrap gap-1.5">
      {steps.map((s) => {
        const i = PIPELINE.indexOf(s);
        const active = s === state;
        const done = idx > i || state === "COMPLETED";
        return (
          <li
            key={s}
            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
              active
                ? `${STATE_META[s].chip} ring-1 ring-current`
                : done
                  ? "bg-slate-100 text-slate-500"
                  : "bg-white text-slate-400 ring-1 ring-slate-200"
            }`}
          >
            {STATE_META[s].label}
          </li>
        );
      })}
    </ol>
  );
}
