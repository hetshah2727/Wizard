"use client";

import { useAgent } from "@/context/AgentContext";
import { assetUrl } from "@/services/api";
import AnnotationEditor, { suggestionToAnnotation } from "./AnnotationEditor";

const STATUS_TEXT: Record<string, string> = {
  success: "Element identified",
  ambiguous: "Ambiguous target",
  not_found: "Element not found",
  invalid_coordinates: "Invalid coordinates",
  error: "Vision error",
  skipped: "Vision skipped",
};

/** Review/edit the draft produced by the agent, then save or discard it. */
export default function DraftPanel() {
  const a = useAgent();
  const d = a.draft;
  if (!d) return null;
  const analysis = a.analysis;
  const suggestions = analysis?.candidates?.filter(
    (c) => !a.draftAnnotations.some((x) => x.x1 === c.bbox.x1 && x.y1 === c.bbox.y1 && x.x2 === c.bbox.x2),
  ) ?? [];

  return (
    <section className="card border-orange-200 p-5 ring-2 ring-orange-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="label text-orange-700!">Draft report · awaiting confirmation</div>
          <input
            className="mt-1 w-full border-0 bg-transparent p-0 text-lg font-semibold text-slate-900 outline-none focus:ring-0"
            value={a.draftTitle}
            maxLength={200}
            onChange={(e) => a.setDraftTitle(e.target.value)}
            aria-label="Report title"
          />
          <p className="text-sm text-slate-600">
            “{d.transcription || "manual capture"}” · {d.image_width}×{d.image_height}px
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-danger" onClick={() => void a.discardDraft()} disabled={a.saving}>
            Discard
          </button>
          <button className="btn-primary" onClick={() => void a.saveDraft()} disabled={a.saving}>
            {a.saving ? "Saving…" : "Save report"}
          </button>
        </div>
      </div>

      {analysis ? (
        <div
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${
            analysis.status === "success" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"
          }`}
        >
          <b>{STATUS_TEXT[analysis.status] ?? analysis.status}</b>
          {analysis.provider ? (
            <span className="opacity-70">
              {" "}
              · {analysis.provider}
              {analysis.model ? ` (${analysis.model})` : ""}
            </span>
          ) : null}
          {analysis.message ? <span> — {analysis.message}</span> : null}
        </div>
      ) : null}

      <div className="mt-4">
        <AnnotationEditor
          imageUrl={assetUrl(d.original_url)}
          width={d.image_width}
          height={d.image_height}
          annotations={a.draftAnnotations}
          onChange={a.setDraftAnnotations}
          suggestions={suggestions}
          onAcceptSuggestion={(s) => a.setDraftAnnotations([...a.draftAnnotations, suggestionToAnnotation(s)])}
        />
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Tip: say the wake phrase followed by “save this report”, or add another annotation by voice, e.g. “highlight the
        footer, spacing is wrong”.
      </p>
    </section>
  );
}
