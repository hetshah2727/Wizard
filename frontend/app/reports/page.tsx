"use client";

import { useCallback, useEffect, useState } from "react";
import ReportCard from "@/components/ReportCard";
import type { ReportSummary } from "@/lib/types";
import { api } from "@/services/api";

const PAGE = 12;

export default function ReportsPage() {
  const [status, setStatus] = useState<"saved" | "draft" | "all">("saved");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<ReportSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.listReports({ status, q: query || undefined, limit: PAGE, offset });
      setItems(r.items);
      setTotal(r.total);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [status, query, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Report history</h1>
        <p className="text-sm text-slate-500">{total} report{total === 1 ? "" : "s"}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(["saved", "draft", "all"] as const).map((s) => (
            <button
              key={s}
              onClick={() => {
                setStatus(s);
                setOffset(0);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                status === s ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {s === "draft" ? "Drafts" : s}
            </button>
          ))}
        </div>
        <form
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setOffset(0);
            setQuery(q.trim());
          }}
        >
          <input
            className="input max-w-md"
            placeholder="Search title, transcription or requested change"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={200}
          />
          <button className="btn-secondary">Search</button>
        </form>
      </div>

      {error ? <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      {loading && !items.length ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((r) => (
            <ReportCard key={r.id} report={r} />
          ))}
        </div>
      ) : (
        <p className="card p-8 text-center text-sm text-slate-500">No reports match.</p>
      )}

      {total > PAGE ? (
        <div className="flex items-center justify-center gap-3">
          <button className="btn-secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            ← Previous
          </button>
          <span className="text-sm text-slate-500">
            {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
          </span>
          <button className="btn-secondary" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
            Next →
          </button>
        </div>
      ) : null}
    </div>
  );
}
