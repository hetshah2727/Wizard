"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Annotation } from "@/lib/types";
import { assetUrl, downloadUrl } from "@/services/api";
import { Check, Download, External, Eye, Mic, X } from "./icons";

export interface ChatShot {
  reportId: string;
  title: string;
  transcription: string;
  width: number;
  height: number;
  originalUrl: string;
  annotatedUrl: string;
  annotations: Annotation[];
  status?: "draft" | "saved" | "discarded";
}

const STATUS_CHIP = {
  draft: { label: "Draft", cls: "bg-warn-soft text-warn" },
  saved: { label: "Saved", cls: "bg-success-soft text-success" },
  discarded: { label: "Discarded", cls: "bg-subtle text-faint" },
} as const;

/**
 * The agent's finished bug report, delivered into the conversation: the final annotated
 * screenshot (the same PNG the report and dashboard use), the recognised instruction and each
 * mark's comment. The capture stage has already played the marking; this is the result.
 */
export default function ScreenshotMessage({ shot, animate }: { shot: ChatShot; animate: boolean }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const comments = shot.annotations.filter((a) => a.comment.trim());
  const status = shot.status ?? "draft";
  const chip = STATUS_CHIP[status];
  if (status === "discarded") {
    // the report (and its image) is gone; keep a trace in the conversation
    return (
      <div className="w-full max-w-[min(100%,26rem)] rounded-2xl rounded-bl-md border border-dashed border-line px-3.5 py-2 text-[12.5px] text-faint" data-testid="chat-screenshot-discarded">
        Report discarded · {shot.title}
      </div>
    );
  }

  return (
    <motion.figure
      className="shot-msg w-full max-w-[min(100%,26rem)] overflow-hidden rounded-2xl rounded-bl-md border border-line bg-surface"
      initial={animate ? { opacity: 0, y: 14, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 26 }}
      data-testid="chat-screenshot"
    >
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2 text-[12.5px]">
        <motion.span
          className="grid h-5 w-5 place-items-center rounded-full bg-success-solid text-white"
          initial={animate ? { scale: 0, rotate: -45 } : false}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ delay: 0.15, type: "spring", stiffness: 500, damping: 20 }}
        >
          <Check size={12} />
        </motion.span>
        <span className="font-semibold text-heading">Bug report ready</span>
        <span className="min-w-0 flex-1 truncate text-faint">· {shot.title}</span>
        <motion.span
          key={status}
          className={`shrink-0 rounded-full px-2 py-px text-[11px] font-medium ${chip.cls}`}
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 24 }}
          data-testid="chat-screenshot-status"
        >
          {chip.label}
        </motion.span>
      </div>
      <button
        type="button"
        className={`group relative block w-full cursor-zoom-in bg-subtle ${loaded ? "" : "skeleton"}`}
        style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
        onClick={() => setOpen(true)}
        aria-label="Preview annotated screenshot"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetUrl(shot.annotatedUrl)}
          alt={`Annotated screenshot: ${shot.title}`}
          className="absolute inset-0 h-full w-full object-contain transition-opacity duration-500"
          style={{ opacity: loaded ? 1 : 0 }}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(true)}
        />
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
            {comments.map((a) => (
              <li key={shot.annotations.indexOf(a)} className="flex items-start gap-2 text-fg">
                <span
                  className="mt-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white"
                  style={{ background: a.color || "#EF4444" }}
                >
                  {shot.annotations.indexOf(a) + 1}
                </span>
                <span className="min-w-0">
                  {a.element_name ? <span className="font-medium">{a.element_name}: </span> : null}
                  {a.comment}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}>
            <Eye size={14} /> Preview
          </button>
          <a className="btn-secondary btn-sm" href={downloadUrl(shot.annotatedUrl)} download>
            <Download size={14} /> Download
          </a>
          <Link className="btn-ghost btn-sm" href={`/reports/${shot.reportId}`}>
            <External size={14} /> Open report
          </Link>
        </div>
      </figcaption>
      {open ? <Lightbox shot={shot} onClose={() => setOpen(false)} /> : null}
    </motion.figure>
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
