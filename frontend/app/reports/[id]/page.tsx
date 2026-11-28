"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AnnotationEditor from "@/components/AnnotationEditor";
import { formatDate } from "@/components/ReportCard";
import ReportImage from "@/components/ReportImage";
import { ArrowLeft, ChevronRight, Columns, Download, Pencil, Trash } from "@/components/icons";
import { prefersReducedMotion, Segmented } from "@/components/motion";
import type { Annotation, Report } from "@/lib/types";
import { api, assetUrl, downloadUrl, stripAnnotation } from "@/services/api";

type View = "annotated" | "original" | "compare";

/** Drag the handle to wipe between the original and the annotated screenshot. */
function CompareSlider({ before, after, alt }: { before: string; after: string; alt: string }) {
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [peeking, setPeeking] = useState(true);
  // one gentle sweep on open, so it's obvious the divider moves
  useEffect(() => {
    if (prefersReducedMotion()) return setPeeking(false);
    const seq = [35, 65, 50];
    const timers = seq.map((p, i) => setTimeout(() => setPos(p), 250 + i * 420));
    timers.push(setTimeout(() => setPeeking(false), 250 + seq.length * 420));
    return () => timers.forEach(clearTimeout);
  }, []);
  const ease = peeking ? "transition-all duration-[400ms] ease-[var(--ease-out)]" : "";
  return (
    <div className="fade-up group relative overflow-hidden rounded-[var(--radius-inner)] border border-line select-none" data-testid="compare">
      <ReportImage src={after} alt={`${alt} — annotated`} className="block w-full" />
      <div className={`absolute inset-0 overflow-hidden ${ease}`} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        <ReportImage src={before} alt={`${alt} — original`} className="block w-full" />
      </div>
      <div className={`pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,.2)] ${ease}`} style={{ left: `${pos}%` }}>
        <span
          className={`absolute top-1/2 left-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-indigo shadow-[0_2px_8px_rgba(0,0,0,.3)] transition-transform duration-200 group-focus-within:ring-3 group-focus-within:ring-accent ${
            dragging ? "scale-110" : "group-hover:scale-105"
          }`}
          aria-hidden="true"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 6-6 6 6 6M15 6l6 6-6 6" />
          </svg>
        </span>
      </div>
      <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white">Original</span>
      <span className="pointer-events-none absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white">Annotated</span>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => {
          setPeeking(false);
          setPos(Number(e.target.value));
        }}
        onPointerDown={() => {
          setPeeking(false);
          setDragging(true);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        aria-label="Compare original and annotated"
        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="mt-0.5 text-sm whitespace-pre-line text-fg">{children}</dd>
    </div>
  );
}

export default function ReportDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("annotated");
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Annotation[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.getReport(id);
      setReport(r);
      setEdits(r.annotations);
      setTitle(r.title);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (status?: "saved") => {
    if (!report) return;
    setBusy(true);
    try {
      const r = await api.updateReport(report.id, {
        title,
        annotations: edits.map(stripAnnotation),
        ...(status ? { status } : {}),
      });
      setReport(r);
      setEdits(r.annotations);
      setEditing(false);
      setView("annotated");
      setMessage(status ? "Report saved." : "Changes saved.");
    } catch (err) {
      setMessage(`Save failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!report) return;
    setBusy(true);
    try {
      await api.deleteReport(report.id);
      router.push("/reports");
    } catch (err) {
      setMessage(`Delete failed: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="card p-10 text-center">
        <p className="text-sm text-fg">This report couldn’t be loaded.</p>
        <p className="mt-1 text-[13px] text-muted">{error}</p>
        <Link href="/reports" className="btn-secondary btn-sm mt-4">
          <ArrowLeft size={14} /> Back to reports
        </Link>
      </div>
    );
  }
  if (!report)
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading report" data-testid="detail-skeleton">
        <div className="space-y-2">
          <span className="skeleton block h-3 w-16 rounded-md" />
          <span className="skeleton block h-7 w-2/5 rounded-md" />
          <span className="skeleton block h-3 w-28 rounded-md" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <span className="skeleton block aspect-video rounded-xl" />
          <div className="space-y-4">
            <span className="skeleton block h-40 rounded-xl" />
            <span className="skeleton block h-24 rounded-xl" />
          </div>
        </div>
      </div>
    );

  const annotated = assetUrl(report.annotated_url);
  const original = assetUrl(report.original_url);

  return (
    <div className="page-enter space-y-5">
      <div>
        <Link href="/reports" className="btn-secondary btn-sm group">
          <ArrowLeft size={14} className="transition-transform duration-300 group-hover:-translate-x-0.5" /> Reports
        </Link>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-eyebrow">Report</p>
            <h1 className="text-page mt-1.5 text-[26px] sm:text-[32px]">{report.title}</h1>
            <p className="mt-1 text-[13px] text-muted">
              {formatDate(report.created_at)}
              {report.status === "draft" ? (
                <span className="ml-2 rounded-full bg-warn-soft px-2 py-px text-[11px] font-semibold text-warn">Draft</span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {report.status === "draft" ? (
              <button className="btn-primary" disabled={busy} onClick={() => void save("saved")}>
                Save report
              </button>
            ) : null}
            {!editing ? (
              <button className="btn-secondary" onClick={() => setEditing(true)}>
                <Pencil size={14} /> Edit markup
              </button>
            ) : null}
            {confirmDelete ? (
              <div className="slide-in-right flex items-center gap-2" role="group" aria-label="Confirm delete">
                <span className="text-[13px] text-muted">Delete permanently?</span>
                <button className="btn-danger btn-sm" disabled={busy} onClick={() => void remove()} autoFocus>
                  Delete
                </button>
                <button className="btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </div>
            ) : (
              <button className="btn-icon hover:bg-danger-soft hover:text-danger" aria-label="Delete report" onClick={() => setConfirmDelete(true)}>
                <Trash />
              </button>
            )}
          </div>
        </div>
      </div>

      {message ? (
        <div role="status" key={message} className="glass fade-up rounded-2xl px-4 py-2.5 text-[13px] text-fg">
          {message}
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="card p-4 sm:p-5" aria-label="Screenshot">
          {editing ? (
            <div className="fade-up">
              <label className="label" htmlFor="edit-title">
                Title
              </label>
              <input id="edit-title" className="input mt-1 mb-4" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              <AnnotationEditor
                imageUrl={original}
                width={report.image_width}
                height={report.image_height}
                annotations={edits}
                onChange={setEdits}
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setEdits(report.annotations);
                    setTitle(report.title);
                    setEditing(false);
                  }}
                >
                  Cancel
                </button>
                <button className="btn-primary" disabled={busy} onClick={() => void save()}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <Segmented
                className="mb-3"
                label="Screenshot view"
                value={view}
                onChange={setView}
                items={[
                  { id: "annotated", label: "Annotated" },
                  { id: "original", label: "Original" },
                  { id: "compare", label: "Compare", icon: <Columns size={13} /> },
                ]}
              />
              {view === "compare" ? (
                <CompareSlider before={original} after={annotated} alt={report.title} />
              ) : (
                <a
                  key={view}
                  href={view === "annotated" ? annotated : original}
                  target="_blank"
                  rel="noreferrer"
                  className="fade-up block overflow-hidden rounded-[var(--radius-inner)] transition-shadow hover:shadow-[var(--shadow-hover)]"
                >
                  <ReportImage
                    src={view === "annotated" ? annotated : original}
                    alt={`${view === "annotated" ? "Annotated" : "Original"} screenshot`}
                    className="block min-h-48 w-full rounded-[var(--radius-inner)] border border-line"
                  />
                </a>
              )}
              <p className="mt-2 text-xs text-faint">
                {report.image_width}×{report.image_height}px · the original is never modified
              </p>
            </>
          )}
        </section>

        <aside className="space-y-4">
          <section className="card p-5">
            <dl className="space-y-3.5">
              <Field label="What was said">{report.transcription || "—"}</Field>
              <Field label="Requested change">{report.requested_change || "—"}</Field>
              <Field label="Element">{report.target_description || "—"}</Field>
            </dl>
          </section>

          <section className="card p-5">
            <p className="text-eyebrow mb-3">Markup</p>
            {report.annotations.length ? (
              <ol className="stagger -mx-2 space-y-0.5">
                {report.annotations.map((a, i) => (
                  <li key={a.id ?? i} className="flex gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-colors hover:bg-subtle" style={{ "--i": i } as React.CSSProperties}>
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold text-white" style={{ background: a.color }}>
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-fg">{a.element_name || "Unnamed element"}</p>
                      <p className="text-xs text-muted">
                        {a.annotation_type}
                        {a.confidence !== null ? ` · ${Math.round(a.confidence * 100)}% sure` : ""}
                      </p>
                      {a.comment ? <p className="mt-0.5 text-xs text-fg">{a.comment}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-muted">No markup.</p>
            )}
          </section>

          <section className="card p-5">
            <p className="text-eyebrow mb-3">Download</p>
            <div className="flex flex-wrap gap-2">
              <a className="btn-secondary btn-sm" href={downloadUrl(report.annotated_url)}>
                <Download size={14} /> Annotated
              </a>
              <a className="btn-secondary btn-sm" href={downloadUrl(report.original_url)}>
                <Download size={14} /> Original
              </a>
              <a className="btn-secondary btn-sm" href={assetUrl(`/api/reports/${report.id}/export`)}>
                <Download size={14} /> JSON
              </a>
            </div>
          </section>

          <details className="card group collapsible">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13px] font-medium text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
              <ChevronRight size={14} className="transition-transform duration-300 group-open:rotate-90" />
              Technical details
            </summary>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line px-4 py-3 text-xs">
              <dt className="text-faint">ID</dt>
              <dd className="truncate font-mono text-muted">{report.id}</dd>
              <dt className="text-faint">Intent</dt>
              <dd className="font-mono text-muted">{report.command_intent}</dd>
              <dt className="text-faint">Vision</dt>
              <dd className="text-muted">
                {report.vision_provider ? `${report.vision_provider} ${report.vision_model}`.trim() : "—"}
                {report.vision_status ? ` · ${report.vision_status}` : ""}
              </dd>
              <dt className="text-faint">Updated</dt>
              <dd className="text-muted">{formatDate(report.updated_at)}</dd>
            </dl>
            {report.vision_message ? <p className="border-t border-line px-4 py-3 text-xs text-muted">{report.vision_message}</p> : null}
          </details>
        </aside>
      </div>
    </div>
  );
}
