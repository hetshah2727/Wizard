"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import DraftPanel from "@/components/DraftPanel";
import ReportCard from "@/components/ReportCard";
import ScreenCapture from "@/components/ScreenCapture";
import ScreenshotPreview from "@/components/ScreenshotPreview";
import VoiceAgent from "@/components/VoiceAgent";
import { useAgent } from "@/context/AgentContext";
import type { ReportStats, ReportSummary } from "@/lib/types";
import { api } from "@/services/api";

function StatCard({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="label">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
      {hint ? <div className="text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

export default function DashboardPage() {
  const a = useAgent();
  const [stats, setStats] = useState<ReportStats | null>(null);
  const [recent, setRecent] = useState<ReportSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api.stats(), api.listReports({ status: "saved", limit: 6 })]);
      setStats(s);
      setRecent(r.items);
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener("vva:reports-changed", h);
    return () => window.removeEventListener("vva:reports-changed", h);
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500">
            Speak a bug, get an annotated screenshot and a structured report. The agent never changes your app.
          </p>
        </div>
      </div>

      {loadError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Cannot reach the backend: {loadError}. Start it with <code>uvicorn main:app --port 8000</code> in{" "}
          <code>backend/</code>.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="Total reports" value={stats?.total_reports ?? "–"} />
        <StatCard label="Last 7 days" value={stats?.last_7_days ?? "–"} />
        <StatCard label="Annotations" value={stats?.total_annotations ?? "–"} />
        <StatCard
          label="Agent"
          value={a.running ? (a.socketStatus === "connected" ? "Running" : a.socketStatus) : "Stopped"}
          hint={`Mic: ${a.mic.status} · Screen: ${a.screen.isSharing ? "sharing" : "not shared"}`}
        />
      </div>

      <DraftPanel />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <VoiceAgent />
        <div className="space-y-6">
          <ScreenCapture />
          <ScreenshotPreview />
        </div>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Recent bug reports</h2>
          <Link href="/reports" className="text-sm font-medium text-brand-600 hover:underline">
            View all →
          </Link>
        </div>
        {recent.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((r) => (
              <ReportCard key={r.id} report={r} />
            ))}
          </div>
        ) : (
          <p className="card p-6 text-sm text-slate-500">No saved reports yet.</p>
        )}
      </section>

      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Activity</h2>
        {a.log.length ? (
          <ul className="mt-2 max-h-52 space-y-1 overflow-auto font-mono text-xs text-slate-600">
            {a.log.map((l, i) => (
              <li key={i}>
                <span className="text-slate-400">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Agent events will appear here.</p>
        )}
      </section>
    </div>
  );
}
