"use client";

import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { BACKEND_URL } from "@/services/api";

interface OverlayInfo {
  connected: number;
  versions: string[];
  expected_version: string;
  outdated: boolean;
}

/** Shows whether the on-page assistant (browser extension) is connected and current. */
function OverlayStatus() {
  const [info, setInfo] = useState<OverlayInfo | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`${BACKEND_URL}/api/overlay`)
        .then((r) => r.json())
        .then((d) => alive && setInfo(d))
        .catch(() => alive && setInfo(null));
    load();
    const t = setInterval(load, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (!info) return null;
  const ok = info.connected > 0 && !info.outdated;
  return (
    <div
      className={`mt-3 rounded-lg px-3 py-2 text-xs ${
        ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"
      }`}
    >
      <b>On-page assistant: </b>
      {info.connected === 0 ? (
        <>
          extension not connected. Load <code>voice-visual-agent\extension</code> in <code>chrome://extensions</code>{" "}
          (Developer mode → Load unpacked).
        </>
      ) : info.outdated ? (
        <>
          extension is outdated (v{info.versions.join(", v")}). Open <code>chrome://extensions</code> and click{" "}
          <b>↻ reload</b> on “Voice-to-Visual Agent Overlay”.
        </>
      ) : (
        <>connected ✓ (v{info.versions.join(", ")}). It appears on the right edge of the shared tab.</>
      )}
    </div>
  );
}

export default function ScreenCapture() {
  const a = useAgent();
  const { screen } = a;
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = screen.stream;
      if (screen.stream) void videoRef.current.play().catch(() => undefined);
    }
  }, [screen.stream]);

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Screen sharing</h2>
          <p className="text-sm text-slate-500">Share the browser tab of the app you are testing.</p>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
            screen.isSharing ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
          }`}
        >
          {screen.isSharing ? "● Sharing" : screen.status === "requesting" ? "Waiting for selection…" : "Not sharing"}
        </span>
      </div>

      <div className="relative mt-4 aspect-video overflow-hidden rounded-lg bg-slate-900">
        {screen.isSharing ? (
          <video ref={videoRef} muted playsInline className="h-full w-full object-contain" />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-400">
            {screen.supported
              ? "No tab shared. Your screen is only captured when you give a capture command."
              : "Screen sharing is not supported in this browser."}
          </div>
        )}
      </div>

      {screen.surface ? (
        <p className="mt-2 truncate text-xs text-slate-500" title={screen.surface.label}>
          {screen.surface.type} · {screen.surface.width}×{screen.surface.height} · {screen.surface.label}
        </p>
      ) : null}
      {screen.error ? <p className="mt-2 text-sm text-amber-700">{screen.error}</p> : null}
      <OverlayStatus />
      {/* on-page assistant status */}

      <div className="mt-4 flex flex-wrap gap-2">
        {screen.isSharing ? (
          <>
            <button className="btn-secondary" onClick={a.captureNow} disabled={!a.running}>
              📸 Capture now
            </button>
            <button className="btn-ghost" onClick={a.stopShare}>
              Stop sharing
            </button>
          </>
        ) : (
          <button className="btn-primary" onClick={() => void a.shareScreen()} disabled={!screen.supported}>
            Share tab
          </button>
        )}
      </div>
    </section>
  );
}
