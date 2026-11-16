"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AnnotationEditor from "@/components/AnnotationEditor";
import { formatDate } from "@/components/ReportCard";
import type { Annotation, Report } from "@/lib/types";
import { api, assetUrl, downloadUrl, stripAnnotation } from "@/services/api";

type Tab = "annotated" | "original" | "edit";

export default function ReportDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("annotated");
  const [edits, setEdits] = useState<Annotation[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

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
      setTab("annotated");
      setMessage("Changes saved and annotated screenshot re-rendered.");
    } catch (err) {
      setMessage(`Save failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!report || !confirm("Delete this report and its screenshots permanently?")) return;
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
      <div className="card p-8 text-center">
        <p className="text-slate-700">{error}</p>
        <Link href="/reports" className="mt-3 inline-block text-sm text-brand-600 hover:underline">
          ← Back to reports
        </Link>
      </div>
    );
  }
  if (!report) return <p className="text-sm text-slate-500">Loading report…</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href="/reports" className="text-sm text-slate-500 hover:text-slate-800">
            ← Report history
          </Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">{report.title}</h1>
          <p className="font-mono text-xs text-slate-500">
            Report ID {report.id} · {formatDate(report.created_at)} ·{" "}
            <span className={report.status === "draft" ? "text-orange-600" : "text-emerald-600"}>{report.status}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-secondary" href={downloadUrl(report.original_url)}>
            ⤓ Original
          </a>
          <a className="btn-secondary" href={downloadUrl(report.annotated_url)}>
            ⤓ Annotated
          </a>
          <a className="btn-secondary" href={assetUrl(`/api/reports/${report.id}/export`)}>
            ⤓ JSON
          </a>
          {report.status === "draft" ? (
            <button className="btn-primary" disabled={busy} onClick={() => void save("saved")}>
              Save report
            </button>
          ) : null}
          <button className="btn-danger" disabled={busy} onClick={() => void remove()}>
            Delete
          </button>
        </div>
      </div>

      {message ? <div className="rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-700">{message}</div> : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <section className="card p-4">
          <div className="mb-3 flex gap-1">
            {(["annotated", "original", "edit"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                  tab === t ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t === "edit" ? "Edit annotations" : `${t} screenshot`}
              </button>
            ))}
          </div>
          {tab === "edit" ? (
            <>
              <input
                className="input mb-3"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                aria-label="Title"
              />
              <AnnotationEditor
                imageUrl={assetUrl(report.original_url)}
                width={report.image_width}
                height={report.image_height}
                annotations={edits}
                onChange={setEdits}
              />
              <div className="mt-3 flex justify-end gap-2">
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setEdits(report.annotations);
                    setTitle(report.title);
                    setTab("annotated");
                  }}
                >
                  Cancel
                </button>
                <button className="btn-primary" disabled={busy} onClick={() => void save()}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </>
          ) : (
            <a href={assetUrl(tab === "annotated" ? report.annotated_url : report.original_url)} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={assetUrl(tab === "annotated" ? report.annotated_url : report.original_url)}
                alt={`${tab} screenshot`}
                className="w-full rounded-lg border border-slate-200"
              />
            </a>
          )}
          <p className="mt-2 text-xs text-slate-500">
            {report.image_width}×{report.image_height}px · original screenshot is never modified
          </p>
        </section>

        <aside className="space-y-4">
          <section className="card p-4">
            <div className="label">Voice transcription</div>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-900">{report.transcription || "—"}</p>
            <div className="label mt-4">Requested change</div>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-900">{report.requested_change || "—"}</p>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-slate-500">Intent</dt>
              <dd className="font-mono text-xs leading-5">{report.command_intent}</dd>
              <dt className="text-slate-500">Target</dt>
              <dd>{report.target_description || "—"}</dd>
              <dt className="text-slate-500">Vision</dt>
              <dd>
                {report.vision_provider ? `${report.vision_provider} ${report.vision_model}`.trim() : "—"}
                {report.vision_status ? <span className="text-slate-500"> · {report.vision_status}</span> : null}
              </dd>
              <dt className="text-slate-500">Created</dt>
              <dd>{formatDate(report.created_at)}</dd>
              <dt className="text-slate-500">Updated</dt>
              <dd>{formatDate(report.updated_at)}</dd>
            </dl>
            {report.vision_message ? <p className="mt-3 text-xs text-slate-500">{report.vision_message}</p> : null}
          </section>

          <section className="card p-4">
            <div className="label mb-2">Identified UI elements</div>
            {report.annotations.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="pb-1">#</th>
                    <th className="pb-1">Element</th>
                    <th className="pb-1">Coordinates</th>
                    <th className="pb-1 text-right">Conf.</th>
                  </tr>
                </thead>
                <tbody>
                  {report.annotations.map((a, i) => (
                    <tr key={a.id ?? i} className="border-t border-slate-100 align-top">
                      <td className="py-1.5">
                        <span className="grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: a.color }}>
                          {i + 1}
                        </span>
                      </td>
                      <td className="py-1.5">
                        <div className="font-medium text-slate-900">{a.element_name || "—"}</div>
                        <div className="text-xs text-slate-500">
                          {a.annotation_type} · {a.source}
                        </div>
                        {a.comment ? <div className="mt-0.5 text-xs text-slate-700">{a.comment}</div> : null}
                      </td>
                      <td className="py-1.5 font-mono text-[11px] text-slate-600">
                        {a.x1},{a.y1}
                        <br />
                        {a.x2},{a.y2}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {a.confidence !== null ? `${Math.round(a.confidence * 100)}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-slate-500">No annotations.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
