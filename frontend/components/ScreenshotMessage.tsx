"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Annotation } from "@/lib/types";
import { pencilStrokesFor, strokeFor, strokeToPath } from "@/lib/pencil";
import { assetUrl, downloadUrl } from "@/services/api";
import { Download, Eye, Mic, X } from "./icons";
import { prefersReducedMotion } from "./motion";

export interface ChatShot {
  reportId: string;
  title: string;
  transcription: string;
  width: number;
  height: number;
  originalUrl: string;
  annotatedUrl: string;
  annotations: Annotation[];
}

const DRAW_MS = 900; // per pencil stroke group (one annotation)

/**
 * A chat message carrying the annotated screenshot. When it first appears, a coloured-pencil
 * stroke is traced over the captured frame (same geometry the backend bakes into the PNG),
 * then the baked image fades in under it. The live page is never touched — this is the copy.
 */
export default function ScreenshotMessage({
  shot,
  animate,
}: {
  shot: ChatShot;
  animate: boolean;
}) {
  const [phase, setPhase] = useState<"loading" | "drawing" | "done">(
    animate && !prefersReducedMotion() ? "loading" : "done",
  );
  const [baseReady, setBaseReady] = useState(false);
  const [finalReady, setFinalReady] = useState(false);
  const [open, setOpen] = useState(false);

  const groups = useMemo(
    () =>
      shot.annotations.map((a, i) => ({
        color: a.color || "#EF4444",
        paths: pencilStrokesFor(a, i + 1, shot.width, shot.height).map(
          strokeToPath,
        ),
      })),
    [shot],
  );
  const drawable = groups.filter((g) => g.paths.length);
  const sw = strokeFor(shot.width, shot.height) * 1.25;

  useEffect(() => {
    if (phase === "loading" && baseReady)
      setPhase(drawable.length ? "drawing" : "done");
  }, [phase, baseReady, drawable.length]);
  useEffect(() => {
    if (phase !== "drawing" || !finalReady) return;
    const t = setTimeout(
      () => setPhase("done"),
      drawable.length * DRAW_MS + 250,
    );
    return () => clearTimeout(t);
  }, [phase, finalReady, drawable.length]);

  const comments = shot.annotations.filter((a) => a.comment.trim());

  return (
    <figure
      className="shot-msg slide-in-left w-full max-w-[min(100%,26rem)] overflow-hidden rounded-2xl rounded-bl-md border border-line bg-surface"
      data-testid="chat-screenshot"
    >
      <button
        type="button"
        className="group relative block w-full cursor-zoom-in bg-subtle"
        style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
        onClick={() => setOpen(true)}
        aria-label="Preview annotated screenshot"
      >
        {/* the captured frame, then the annotated copy over it */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetUrl(shot.originalUrl)}
          alt=""
          className="absolute inset-0 h-full w-full object-contain"
          onLoad={() => setBaseReady(true)}
          onError={() => setPhase("done")}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetUrl(shot.annotatedUrl)}
          alt={`Annotated screenshot: ${shot.title}`}
          className="absolute inset-0 h-full w-full object-contain transition-opacity duration-500"
          style={{ opacity: phase === "done" ? 1 : 0 }}
          onLoad={() => setFinalReady(true)}
          onError={() => setFinalReady(true)}
        />
        {phase !== "done" ? (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 ${shot.width} ${shot.height}`}
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <defs>
              <filter
                id={`pencil-${shot.reportId}`}
                x="-5%"
                y="-5%"
                width="110%"
                height="110%"
              >
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.9"
                  numOctaves="2"
                  seed="3"
                  result="n"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="n"
                  scale={sw * 0.6}
                  result="d"
                />
                <feComposite
                  in="d"
                  in2="n"
                  operator="arithmetic"
                  k1="0"
                  k2="1"
                  k3="-0.25"
                  k4="0"
                />
              </filter>
            </defs>
            {phase === "drawing"
              ? drawable.map((g, gi) =>
                  g.paths.map((d, pi) => (
                    <path
                      key={`${gi}-${pi}`}
                      d={d}
                      pathLength={1}
                      className="pencil-draw"
                      fill="none"
                      stroke={g.color}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      filter={`url(#pencil-${shot.reportId})`}
                      style={{
                        animationDuration: `${DRAW_MS / g.paths.length}ms`,
                        animationDelay: `${gi * DRAW_MS + (pi * DRAW_MS) / g.paths.length}ms`,
                      }}
                    />
                  )),
                )
              : null}
          </svg>
        ) : null}
        {phase === "loading" ? (
          <span
            className="snip-flash absolute inset-0 bg-white"
            aria-hidden="true"
          />
        ) : null}
        <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <Eye size={12} /> Preview
        </span>
      </button>
      <figcaption className="space-y-1.5 px-3.5 py-2.5 text-sm">
        {shot.transcription ? (
          <p className="flex gap-1.5 text-muted">
            <Mic size={14} className="mt-0.5 shrink-0 text-faint" />
            <span className="italic">“{shot.transcription}”</span>
          </p>
        ) : null}
        {comments.length ? (
          <ul className="space-y-1">
            {comments.map((a, i) => (
              <li key={i} className="flex items-start gap-2 text-fg">
                <span
                  className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white"
                  style={{ background: a.color || "#EF4444" }}
                >
                  {shot.annotations.indexOf(a) + 1}
                </span>
                <span className="min-w-0">
                  {a.element_name ? (
                    <span className="font-medium">{a.element_name}: </span>
                  ) : null}
                  {a.comment}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex gap-1.5 pt-1">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setOpen(true)}
          >
            <Eye size={14} /> Preview
          </button>
          <a
            className="btn-secondary btn-sm"
            href={downloadUrl(shot.annotatedUrl)}
            download
          >
            <Download size={14} /> Download
          </a>
        </div>
      </figcaption>
      {open ? <Lightbox shot={shot} onClose={() => setOpen(false)} /> : null}
    </figure>
  );
}

function Lightbox({ shot, onClose }: { shot: ChatShot; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot preview"
      className="fade-in fixed inset-0 z-[60] flex flex-col bg-black/80 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          {shot.title}
        </p>
        <button
          type="button"
          className="btn-sm rounded-lg bg-white/10 px-3 text-white hover:bg-white/20"
          aria-pressed={showOriginal}
          onClick={() => setShowOriginal((v) => !v)}
        >
          {showOriginal ? "Show annotated" : "Show original"}
        </button>
        <a
          className="btn-primary btn-sm"
          href={downloadUrl(
            showOriginal ? shot.originalUrl : shot.annotatedUrl,
          )}
          download
        >
          <Download size={14} /> Download
        </a>
        <button
          ref={closeRef}
          type="button"
          className="btn-icon text-white hover:bg-white/10 hover:text-white"
          onClick={onClose}
          aria-label="Close preview"
        >
          <X />
        </button>
      </div>
      <div
        className="flex min-h-0 flex-1 items-center justify-center"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetUrl(showOriginal ? shot.originalUrl : shot.annotatedUrl)}
          alt={
            showOriginal
              ? "Original screenshot"
              : `Annotated screenshot: ${shot.title}`
          }
          className="pop max-h-full max-w-full rounded-lg object-contain shadow-2xl"
        />
      </div>
    </div>,
    document.body,
  );
}
