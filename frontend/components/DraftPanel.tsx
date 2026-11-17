"use client";

import { useCallback, useEffect, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { assetUrl } from "@/services/api";
import AnnotationEditor, { suggestionToAnnotation } from "./AnnotationEditor";
import { Alert, Check } from "./icons";

const STATUS_TEXT: Record<string, string> = {
  success: "Found it",
  ambiguous: "Not sure which element you meant",
  not_found: "Couldn’t find that element",
  invalid_coordinates: "Couldn’t place the markup",
  error: "Element finder failed",
  skipped: "Element finder skipped",
};

function isTyping(el: Element | null) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded border border-line bg-subtle px-1.5 py-px font-sans text-[11px] text-muted">{children}</kbd>
);

/** Review the draft the agent produced — the main thing on screen until it's saved or discarded. */
export default function DraftPanel() {
  const a = useAgent();
  const d = a.draft;
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => setConfirmDiscard(false), [d?.id]);

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (!d || a.saving || isTyping(document.activeElement)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        void a.saveDraft();
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (confirmDiscard) setConfirmDiscard(false);
        else setConfirmDiscard(true);
      }
    },
    [d, a, confirmDiscard],
  );

  useEffect(() => {
    if (!d) return;
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [d, onKey]);

  if (!d) return null;
  const analysis = a.analysis;
  const ok = analysis?.status === "success";
  const suggestions =
    analysis?.candidates?.filter(
      (c) => !a.draftAnnotations.some((x) => x.x1 === c.bbox.x1 && x.y1 === c.bbox.y1 && x.x2 === c.bbox.x2),
    ) ?? [];

  return (
    <section
      className="card fade-up overflow-hidden ring-1 ring-warn/40"
      aria-labelledby="draft-title"
      data-testid="draft-panel"
    >
      <div className="flex flex-wrap items-start gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1 basis-64">
          <p id="draft-title" className="flex items-center gap-2 text-[13px] font-medium text-warn">
            <span className="relative grid h-2 w-2" aria-hidden="true">
              <span className="absolute inset-0 animate-ping rounded-full bg-warn-solid/60" />
              <span className="relative h-2 w-2 rounded-full bg-warn-solid" />
            </span>{" "}
            Draft — review before saving
          </p>
          <input
            className="mt-1 -ml-1 w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-lg font-semibold text-fg outline-none transition-colors hover:border-line hover:bg-subtle/60 focus:border-accent focus:bg-surface"
            value={a.draftTitle}
            maxLength={200}
            onChange={(e) => a.setDraftTitle(e.target.value)}
            aria-label="Report title"
          />
          <p className="text-[13px] text-muted">“{d.transcription || "manual capture"}”</p>
        </div>
        <div className="flex items-center gap-2">
          {confirmDiscard ? (
            <div className="slide-in-right flex items-center gap-2" role="group" aria-label="Confirm discard">
              <span className="text-[13px] text-muted">Discard this draft?</span>
              <button className="btn-danger btn-sm" onClick={() => void a.discardDraft()} autoFocus>
                Discard
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setConfirmDiscard(false)}>
                Keep
              </button>
            </div>
          ) : (
            <>
              <button className="btn-ghost" onClick={() => setConfirmDiscard(true)} disabled={a.saving}>
                Discard
              </button>
              <button className="btn-primary" onClick={() => void a.saveDraft()} disabled={a.saving}>
                {a.saving ? "Saving…" : "Save report"}
              </button>
            </>
          )}
        </div>
      </div>

      {analysis ? (
        <div key={analysis.status} className={`fade-up flex items-start gap-2 px-5 py-2.5 text-[13px] ${ok ? "bg-success-soft" : "bg-warn-soft"}`}>
          {ok ? <Check size={15} className="pop mt-0.5 shrink-0 text-success" /> : <Alert size={15} className="mt-0.5 shrink-0 text-warn" />}
          <p className="text-fg">
            <b className="font-medium">{STATUS_TEXT[analysis.status] ?? analysis.status}</b>
            {analysis.message ? <span className="text-muted"> — {analysis.message}</span> : null}
          </p>
        </div>
      ) : null}

      <div className="p-5">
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
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-2.5 text-xs text-faint">
        <span>
          <Kbd>Enter</Kbd> save
        </span>
        <span>
          <Kbd>Esc</Kbd> discard
        </span>
        <span>Or say “save it”, or add more: “Hey Visual, also box the footer”.</span>
      </p>
    </section>
  );
}
