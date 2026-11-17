"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import EmptyState from "@/components/EmptyState";
import ReportRow from "@/components/ReportCard";
import { Search } from "@/components/icons";
import type { ReportSummary } from "@/lib/types";
import { api } from "@/services/api";

const PAGE = 15;
const FILTERS = [
  { id: "saved", label: "Saved" },
  { id: "draft", label: "Drafts" },
  { id: "all", label: "All" },
] as const;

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

  // search as you type (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      setOffset(0);
      setQuery(q.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-heading">Reports</h1>
        <p className="mt-1 text-sm text-muted" data-testid="report-total">
          {total} {status === "draft" ? "draft" : status === "saved" ? "saved report" : "report"}
          {total === 1 ? "" : "s"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="tablist" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={status === f.id}
              onClick={() => {
                setStatus(f.id);
                setOffset(0);
              }}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                status === f.id ? "bg-ink text-ink-fg" : "text-muted hover:text-fg"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative max-w-sm flex-1 basis-56">
          <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <label htmlFor="report-search" className="sr-only">
            Search reports
          </label>
          <input
            id="report-search"
            type="search"
            className="input pl-9"
            placeholder="Search title, words spoken or change"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={200}
          />
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-fg">
          Couldn’t load reports: {error}
        </div>
      ) : null}

      <section className="card overflow-hidden">
        {loading && !items.length ? (
          <p className="px-5 py-6 text-[13px] text-faint">Loading…</p>
        ) : items.length ? (
          <ul className="divide-y divide-line" data-testid="report-list">
            {items.map((r) => (
              <ReportRow key={r.id} report={r} />
            ))}
          </ul>
        ) : query ? (
          <EmptyState title="No matches" body={`Nothing matches “${query}”. Try a different word.`} />
        ) : (
          <EmptyState
            title={status === "draft" ? "No drafts" : "No reports yet"}
            body="Reports you save from the Capture page appear here."
            action={
              <Link href="/dashboard" className="btn-primary btn-sm">
                Go to Capture
              </Link>
            }
          />
        )}
      </section>

      {total > PAGE ? (
        <nav className="flex items-center justify-between" aria-label="Pagination">
          <span className="text-[13px] text-muted">
            {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
          </span>
          <div className="flex gap-2">
            <button className="btn-secondary btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
              Previous
            </button>
            <button className="btn-secondary btn-sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
              Next
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
