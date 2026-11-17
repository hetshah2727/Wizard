"use client";

import { useEffect, useRef } from "react";
import { useAgent } from "@/context/AgentContext";
import { useSecureContext } from "@/hooks/useEnvironment";
import { Camera, Monitor } from "./icons";

/** The shared tab: live preview, plus the last frame Jarvis captured from it. */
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
    <section className="card overflow-hidden" aria-labelledby="share-title" data-testid="shared-tab">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="share-title" className="text-[15px] font-semibold text-heading">
          Shared tab
        </h2>
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted" data-testid="share-status">
          <span className="relative grid h-2 w-2" aria-hidden="true">
            {screen.isSharing ? <span className="absolute inset-0 animate-ping rounded-full bg-success-solid/50" /> : null}
            <span className={`relative h-2 w-2 rounded-full transition-colors duration-300 ${screen.isSharing ? "bg-success-solid" : "bg-line-strong"}`} />
          </span>
          <span key={screen.isSharing ? "on" : screen.status} className="fade-up">
            {screen.isSharing ? "Sharing" : screen.status === "requesting" ? "Choose a tab…" : "Not sharing"}
          </span>
        </span>
      </div>

      <div className="relative mx-5 aspect-video overflow-hidden rounded-lg bg-stage">
        {screen.isSharing ? (
          <video ref={videoRef} muted playsInline className="fade-in h-full w-full object-contain" aria-label="Live preview of the shared tab" />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center">
            <div className="fade-up">
              <Monitor size={22} className="float mx-auto text-zinc-500" />
              <p className="mt-2 text-[13px] text-zinc-400">
                {!secure || !screen.supported
                  ? "Screen sharing needs the secure version of this page in Chrome, Edge or Firefox."
                  : "Nothing shared. Jarvis only captures when you ask it to."}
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
        ) : (
          <button className="btn-secondary btn-sm" onClick={() => void a.shareScreen()} disabled={!screen.supported || !secure}>
            <Monitor size={14} /> Share tab
          </button>
        )}
      </div>

      {lastShot ? (
        <a
          key={lastShot.at}
          href={lastShot.url}
          target="_blank"
          rel="noreferrer"
          className="row-interactive fade-up flex items-center gap-3 border-t border-line px-5 py-3 transition-colors hover:bg-subtle"
          data-testid="last-capture"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lastShot.url} alt="Last capture" className="row-thumb pop h-10 w-16 rounded border border-line object-cover object-top" />
          <span className="text-[13px] text-muted">
            Last capture · {new Date(lastShot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        </a>
      ) : null}
    </section>
  );
}
