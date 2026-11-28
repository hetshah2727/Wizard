"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "@/components/EmptyState";
import ReportRow from "@/components/ReportCard";
import { Search, X } from "@/components/icons";
import { PageHeader, RowSkeletons, Segmented, useCountUp, useHotkey } from "@/components/motion";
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
  const searchRef = useRef<HTMLInputElement>(null);
  const [listKey, setListKey] = useState(""); // changes only when new results land, so they re-stagger
  const shownTotal = useCountUp(total);
  // "/" jumps to search
  useHotkey("/", (e) => {
    e.preventDefault();
    searchRef.current?.focus();
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.listReports({ status, q: query || undefined, limit: PAGE, offset });
      setItems(r.items);
      setTotal(r.total);
      setListKey(`${status}|${query}|${offset}`);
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
    <div className="page-enter space-y-5">
      <PageHeader eyebrow="Library" title="Reports">
        <p data-testid="report-total">
          <span className="font-bold text-heading tabular-nums">{shownTotal}</span>{" "}
          {status === "draft" ? "draft" : status === "saved" ? "saved report" : "report"}
          {total === 1 ? "" : "s"}
        </p>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          items={FILTERS}
          value={status}
          label="Filter by status"
          onChange={(v) => {
            setStatus(v);
            setOffset(0);
          }}
        />
        <div className="relative max-w-sm flex-1 basis-56">
          <Search className="pointer-events-none absolute top-1/2 left-4 z-10 -translate-y-1/2 text-faint" />
          <label htmlFor="report-search" className="sr-only">
            Search reports
          </label>
          <input
            ref={searchRef}
            id="report-search"
            type="search"
            className="input pr-16 pl-10 [&::-webkit-search-cancel-button]:hidden"
            placeholder="Search title, words spoken or change"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && q) {
                e.preventDefault();
                setQ("");
              }
            }}
            maxLength={200}
          />
          {q ? (
            <button
              type="button"
              className="pop absolute top-1/2 right-2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-faint transition-colors hover:bg-subtle hover:text-fg"
              onClick={() => {
                setQ("");
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-line bg-subtle px-1.5 py-px font-sans text-[11px] text-faint sm:block" aria-hidden="true">
              /
            </kbd>
          )}
          {loading && items.length ? (
            <span className="absolute inset-x-3 -bottom-px h-0.5 overflow-hidden rounded-full" aria-hidden="true">
              <span className="progress-indeterminate block h-full w-1/3 bg-accent" />
            </span>
          ) : null}
        </div>
      </div>

      {error ? (
        <div role="alert" className="fade-up rounded-2xl border border-danger/15 bg-danger-soft px-4 py-3 text-sm text-fg backdrop-blur-xl">
          Couldn’t load reports: {error}
        </div>
      ) : null}

      <section className="card overflow-hidden">
        {loading && !items.length ? (
          <RowSkeletons count={5} />
        ) : items.length ? (
          <ul
            key={listKey}
            className={`stagger divide-y divide-line transition-opacity duration-300 ${loading ? "opacity-60" : ""}`}
            data-testid="report-list"
          >
            {items.map((r, i) => (
              <ReportRow key={r.id} report={r} index={i} />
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
          <span className="glass rounded-full px-3 py-1.5 text-[13px] text-muted tabular-nums">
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
