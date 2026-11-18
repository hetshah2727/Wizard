"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import CaptureStage from "@/components/CaptureStage";
import DraftPanel from "@/components/DraftPanel";
import EmptyState from "@/components/EmptyState";
import ExtensionUpdateBanner from "@/components/ExtensionUpdateBanner";
import ReportRow from "@/components/ReportCard";
import ScreenCapture from "@/components/ScreenCapture";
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
        <h1 className="text-page">Capture</h1>
        <p className="mt-1 text-sm text-faint">Report UI bugs by voice, straight from the tab you’re testing.</p>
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

      <ExtensionUpdateBanner />
      <DraftPanel />

      {/* the one primary surface: conversation on the left, the tab you're testing on the right */}
      <section className="card grid overflow-hidden lg:min-h-[26rem] lg:grid-cols-[minmax(0,1fr)_380px]" aria-label="Session">
        <VoiceAgent />
        <ScreenCapture />
      </section>

      <section className="card overflow-hidden" aria-labelledby="recent-title">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 id="recent-title" className="text-section">
            Recent reports
          </h2>
          <Link href="/reports" className="btn-link text-[13px]">
            View all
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
            <EmptyState title="No reports yet" body="Reports you file by voice appear here." />
          </div>
        )}
      </section>

      <CaptureStage />
    </div>
  );
}
