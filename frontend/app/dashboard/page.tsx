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
import { ChevronRight, Moon, Refresh, Sun } from "@/components/icons";
import { PageHeader, RowSkeletons, useGreeting } from "@/components/motion";
import type { ReportSummary } from "@/lib/types";
import { api } from "@/services/api";

export default function DashboardPage() {
  const [recent, setRecent] = useState<ReportSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const greeting = useGreeting();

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
      <PageHeader
        eyebrow={greeting.text}
        eyebrowIcon={greeting.night ? <Moon size={13} className="text-lilac" /> : <Sun size={14} className="text-warn-solid" />}
        title="Capture"
      >
        Report UI bugs <b className="font-semibold text-heading">by voice</b>, straight from the tab you’re testing.
      </PageHeader>

      {loadError ? (
        <div role="alert" className="fade-up flex flex-wrap items-center gap-3 rounded-2xl border border-danger/15 bg-danger-soft px-4 py-3 text-sm text-fg backdrop-blur-xl">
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
      <section className="card grid overflow-hidden lg:min-h-[28rem] lg:grid-cols-[minmax(0,1fr)_380px]" aria-label="Session">
        <VoiceAgent />
        <ScreenCapture />
      </section>

      <section className="card overflow-hidden" aria-labelledby="recent-title">
        <div className="flex items-center justify-between px-5 py-4 sm:px-6">
          <div>
            <p className="text-eyebrow">Latest</p>
            <h2 id="recent-title" className="text-title mt-0.5">
              Recent reports
            </h2>
          </div>
          <Link href="/reports" className="btn-secondary btn-sm group">
            View all <ChevronRight size={14} className="transition-transform duration-300 group-hover:translate-x-0.5" />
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
