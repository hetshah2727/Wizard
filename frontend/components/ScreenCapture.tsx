"use client";

import { useEffect, useRef } from "react";
import { useAgent } from "@/context/AgentContext";
import { useSecureContext } from "@/hooks/useEnvironment";
import { Camera, Monitor } from "./icons";

/** The shared tab: live preview, plus the last frame Wizard captured from it. */
export default function ScreenCapture() {
  const a = useAgent();
  const { screen, lastShot } = a;
  const secure = useSecureContext();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = screen.stream;
      if (screen.stream) void videoRef.current.play().catch(() => undefined);
    }
  }, [screen.stream]);

  return (
    <section
      // phones, before a session: nothing to preview yet, so don't push the reports down
      className={`${a.running ? "flex" : "hidden lg:flex"} min-w-0 flex-col border-t border-line bg-white/25 lg:border-t-0 lg:border-l dark:bg-white/[0.02]`}
      aria-labelledby="share-title"
      data-testid="shared-tab"
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="share-title" className="text-section">
          Tab preview
        </h2>
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted" data-testid="share-status">
          <span className="relative grid h-2 w-2" aria-hidden="true">
            <span className={`relative h-2 w-2 rounded-full transition-colors duration-300 ${screen.isSharing ? "bg-success-solid" : "bg-line-strong"}`} />
          </span>
          <span key={screen.isSharing ? "on" : screen.status} className="fade-up">
            {screen.isSharing ? "Sharing" : screen.status === "requesting" ? "Choose a tab…" : "Not sharing"}
          </span>
        </span>
      </div>

      <div
        className={`relative mx-5 overflow-hidden rounded-[var(--radius-inner)] ${
          screen.isSharing
            ? "aspect-video bg-stage shadow-[var(--shadow-hover)]"
            : // idle: the placeholder fills the column instead of leaving a grey gap under it
              `min-h-[11rem] flex-1 border border-dashed border-line-strong bg-[var(--tile)] ${a.running ? "" : "mb-5"}`
        }`}
      >
        {screen.isSharing ? (
          <video ref={videoRef} muted playsInline className="fade-in h-full w-full object-contain" aria-label="Live preview of the shared tab" />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center">
            <div className="fade-up">
              <span className="float mx-auto grid h-12 w-12 place-items-center rounded-2xl glass text-muted"><Monitor size={20} /></span>
              <p className="mx-auto mt-3 max-w-[15rem] text-[13px] text-faint">
                {!secure || !screen.supported
                  ? "Screen sharing needs the secure version of this page in Chrome, Edge or Firefox."
                  : a.running
                    ? "Not sharing. Share a tab so Wizard can capture it."
                    : "The tab you share appears here."}
              </p>
            </div>
          </div>
        )}
      </div>

      {screen.surface && !/^[a-z-]+:\/\//.test(screen.surface.label) ? (
        <p className="mx-5 mt-2 truncate text-xs text-faint" title={screen.surface.label}>
          {screen.surface.label}
        </p>
      ) : null}
      {screen.error ? <p className="mx-5 mt-2 text-[13px] text-warn">{screen.error}</p> : null}

      {screen.isSharing || a.running ? (
      <div className="flex flex-wrap gap-2 px-5 pt-3 pb-4">
        {screen.isSharing ? (
          <>
            {a.running ? (
              <button className="btn-secondary btn-sm" onClick={a.captureNow}>
                <Camera size={14} /> Capture now
              </button>
            ) : null}
            <button className="btn-ghost btn-sm" onClick={a.stopShare}>
              Stop sharing
            </button>
          </>
        ) : a.running ? (
          // mid-session (sharing was stopped, or you want a different tab): pick one again here.
          // Before a session, Start session does this — one button, not three.
          <button className="btn-secondary btn-sm" onClick={() => void a.shareScreen()} disabled={!screen.supported || !secure}>
            <Monitor size={14} /> Share a tab
          </button>
        ) : null}
      </div>
      ) : null}

      {lastShot ? (
        <a
          key={lastShot.at}
          href={lastShot.url}
          target="_blank"
          rel="noreferrer"
          className="row-interactive row-glass fade-up flex items-center gap-3 border-t border-line px-5 py-3"
          data-testid="last-capture"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lastShot.url} alt="Last capture" className="row-thumb pop h-10 w-16 rounded-lg border border-line object-cover object-top" />
          <span className="text-[13px] text-muted">
            Last capture · {new Date(lastShot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        </a>
      ) : null}
    </section>
  );
}
