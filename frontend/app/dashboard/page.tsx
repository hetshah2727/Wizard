"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import CaptureStage from "@/components/CaptureStage";
import Diagnostics from "@/components/Diagnostics";
import DraftPanel from "@/components/DraftPanel";
import EmptyState from "@/components/EmptyState";
import ReportRow from "@/components/ReportCard";
import ScreenCapture from "@/components/ScreenCapture";
import SetupChecklist from "@/components/SetupChecklist";
import VoiceAgent from "@/components/VoiceAgent";
import { Refresh } from "@/components/icons";
import { RowSkeletons } from "@/components/motion";
import type { ReportSummary } from "@/lib/types";
import { api } from "@/services/api";

export default function DashboardPage() {
  const [recent, setRecent] = useState<ReportSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.listReports({ status: "all", limit: 5 });
      setRecent(r.items);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener("vva:reports-changed", h);
    return () => window.removeEventListener("vva:reports-changed", h);
  }, [load]);

  return (
    <div className="page-enter space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-heading sm:text-2xl">Capture a bug</h1>
        <p className="mt-1 text-sm text-muted">Point at the problem out loud. Jarvis marks it on a screenshot and files the report.</p>
      </div>

      {loadError ? (
        <div role="alert" className="fade-up flex flex-wrap items-center gap-3 rounded-lg bg-danger-soft px-4 py-3 text-sm text-fg">
          <span className="flex-1">Can’t reach Jarvis right now.</span>
          <button
            className="btn-secondary btn-sm"
            onClick={() => {
              setRetrying(true);
              void load().finally(() => setTimeout(() => setRetrying(false), 500));
            }}
          >
            <Refresh size={14} className={retrying ? "animate-spin" : ""} /> Retry
          </button>
        </div>
      ) : null}

      <SetupChecklist />
      <DraftPanel />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <VoiceAgent />
        <ScreenCapture />
      </div>

      <section className="card overflow-hidden" aria-labelledby="recent-title">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 id="recent-title" className="text-[15px] font-semibold text-heading">
            Recent reports
          </h2>
          <Link href="/reports" className="group inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
            View all <span className="transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true">→</span>
          </Link>
        </div>
        {recent === null ? (
          <div className="border-t border-line">
            <RowSkeletons count={3} />
          </div>
        ) : recent.length ? (
          <ul className="stagger divide-y divide-line border-t border-line">
            {recent.map((r, i) => (
              <ReportRow key={r.id} report={r} index={i} />
            ))}
          </ul>
        ) : (
          <div className="fade-up border-t border-line">
            <EmptyState title="No reports yet" body="Start a session and say “Hey Visual” — your first report will show up here." />
          </div>
        )}
      </section>

      <Diagnostics />
      <CaptureStage />
    </div>
  );
}
