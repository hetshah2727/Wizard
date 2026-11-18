"use client";

import Link from "next/link";
import { AnimatePresence, animate, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { useLocalExtension } from "@/hooks/useEnvironment";
import { markPlan, prefersReducedMotion, type MarkStep } from "@/lib/capturePlan";
import { strokeFor, strokeToPath } from "@/lib/pencil";
import type { CapturePhase, CaptureRun } from "@/hooks/useVoiceAgent";
import { assetUrl } from "@/services/api";
import { Alert, Camera, Check, External, Mic, Pencil, Scan, X } from "./icons";

/*
 * The capture stage: a floating, non-blocking card in the agent app that plays the whole run on
 * the captured COPY of the shared tab — freeze → inspect → stylus marks the AI-detected element →
 * comment callout → final screenshot. A web page can't draw over another site's tab; on the tab
 * itself the browser extension shows its own overlay. Nothing here touches the shared site.
 */

const EASE = [0.2, 0.8, 0.2, 1] as const;
const STEPS: { phase: CapturePhase; label: string }[] = [
  { phase: "capturing", label: "Capture" },
  { phase: "inspecting", label: "Inspect" },
  { phase: "marking", label: "Mark" },
  { phase: "done", label: "Deliver" },
];
const ORDER: Record<CapturePhase, number> = { capturing: 0, inspecting: 1, marking: 2, done: 3, error: -1 };

const PHASE_UI: Record<CapturePhase, { label: string; icon: React.ReactNode; tone: string }> = {
  capturing: { label: "Capturing the tab", icon: <Camera size={14} />, tone: "text-accent" },
  inspecting: { label: "Inspecting the screenshot", icon: <Scan size={14} />, tone: "text-accent" },
  marking: { label: "Marking the bug", icon: <Pencil size={14} />, tone: "text-accent" },
  done: { label: "Bug report ready", icon: <Check size={14} />, tone: "text-success" },
  error: { label: "Capture failed", icon: <Alert size={14} />, tone: "text-danger" },
};

export default function CaptureStage() {
  const { run, dismissRun } = useAgent();
  return <CaptureStageView run={run} onDismiss={dismissRun} />;
}

export function CaptureStageView({ run, onDismiss }: { run: CaptureRun | null; onDismiss: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-start sm:inset-x-auto sm:bottom-4 sm:left-4">
      <AnimatePresence>
        {run ? (
          <motion.div
            key={run.id}
            className="pointer-events-auto w-full sm:w-[min(540px,calc(100vw-2rem))]"
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97, transition: { duration: 0.25 } }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
          >
            <StageCard run={run} onDismiss={onDismiss} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Extension 1.6+ draws the pencil on the shared tab itself; then this card doesn't repeat it. */
function useMarksOnTab(): boolean {
  const ext = useLocalExtension();
  if (ext.state !== "present" || !ext.connected || !ext.version) return false;
  const [maj, min] = ext.version.split(".").map((n) => parseInt(n, 10) || 0);
  return maj > 1 || (maj === 1 && min >= 6);
}

function useElapsed(since: number, live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [live]);
  return Math.max(0, (now - since) / 1000);
}

function StageCard({ run, onDismiss }: { run: CaptureRun; onDismiss: () => void }) {
  const working = run.phase !== "done" && run.phase !== "error";
  const onTab = useMarksOnTab();
  const ui = run.phase === "marking" && onTab ? { ...PHASE_UI.marking, label: "Marking on your shared tab" } : PHASE_UI[run.phase];
  const elapsed = useElapsed(run.startedAt, working);
  const warn = run.phase === "done" && run.analysis && run.analysis.status !== "success" ? run.analysis.message : null;

  return (
    <div className="stage-shell relative overflow-hidden rounded-2xl p-px" data-phase={run.phase} data-testid="capture-stage">
      {/* gradient ring: turns while the agent works, settles to a solid tone when finished */}
      <motion.div
        aria-hidden="true"
        className="stage-ring absolute -inset-[60%]"
        animate={working ? { rotate: 360 } : { rotate: 0 }}
        transition={working ? { repeat: Infinity, ease: "linear", duration: 4 } : { duration: 0.6 }}
      />
      <div className="relative rounded-[15px] bg-surface/95 backdrop-blur-xl">
        <header className="flex items-center gap-3 px-4 pt-3 pb-2">
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-subtle ${ui.tone}`}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={run.phase}
                initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 24 }}
              >
                {ui.icon}
              </motion.span>
            </AnimatePresence>
          </span>
          <div className="min-w-0 flex-1" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={run.phase}
                className="truncate text-[13.5px] font-semibold text-heading"
                initial={{ y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -6, opacity: 0 }}
                transition={{ duration: 0.22, ease: EASE }}
              >
                {ui.label}
                {run.phase === "inspecting" && run.target ? <span className="font-normal text-muted"> · finding “{run.target}”</span> : null}
              </motion.p>
            </AnimatePresence>
            <Progress phase={run.phase} />
          </div>
          <span className="shrink-0 font-mono text-[11px] text-faint tabular-nums">{working ? `${elapsed.toFixed(1)}s` : ""}</span>
          <button type="button" className="btn-icon h-7 w-7 shrink-0" onClick={onDismiss} aria-label="Close capture preview">
            <X size={14} />
          </button>
        </header>

        <Viewport run={run} onTab={onTab} />

        <footer className="space-y-2 px-4 pt-2.5 pb-3">
          {run.instruction ? (
            <p className="flex gap-2 text-[13px] text-muted">
              <Mic size={14} className="mt-0.5 shrink-0 text-faint" />
              <span className="line-clamp-2 italic">“{run.instruction}”</span>
            </p>
          ) : null}
          {run.phase === "error" && run.error ? <p className="text-[13px] text-danger">{run.error}</p> : null}
          {warn ? (
            <p className="flex gap-2 rounded-lg bg-warn-soft px-2.5 py-1.5 text-[12.5px] text-warn">
              <Alert size={14} className="mt-0.5 shrink-0" />
              {warn} Adjust the markup in the draft above.
            </p>
          ) : null}
          <AnimatePresence>
            {run.phase === "done" && run.report ? (
              <motion.div
                className="flex flex-wrap gap-2"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1, duration: 0.3, ease: EASE }}
              >
                <Link href={`/reports/${run.report.id}`} className="btn-primary btn-sm">
                  <External size={14} /> Open report
                </Link>
                <button type="button" className="btn-ghost btn-sm" onClick={onDismiss}>
                  Done
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </footer>
      </div>
    </div>
  );
}

function Progress({ phase }: { phase: CapturePhase }) {
  const at = ORDER[phase];
  return (
    <div className="mt-1 flex items-center gap-1.5" aria-hidden="true">
      {STEPS.map((s, i) => (
        <div key={s.phase} className="flex items-center gap-1.5">
          <div className="relative h-1 w-9 overflow-hidden rounded-full bg-line">
            <motion.div
              className={`absolute inset-y-0 left-0 rounded-full ${phase === "error" ? "bg-danger-solid" : "bg-accent"}`}
              initial={false}
              animate={{ width: phase === "error" ? (i === 0 ? "100%" : "0%") : i < at || phase === "done" ? "100%" : i === at ? "55%" : "0%" }}
              transition={{ duration: 0.5, ease: EASE }}
            />
          </div>
          <span className={`text-[10.5px] ${i <= at ? "text-muted" : "text-faint"}`}>{s.label}</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ the screenshot viewport
function Viewport({ run, onTab }: { run: CaptureRun; onTab: boolean }) {
  const W = run.width || 1280;
  const H = run.height || 720;
  const frame = run.frameUrl || (run.report ? assetUrl(run.report.original_url) : null);
  const finalUrl = run.report ? assetUrl(run.report.annotated_url) : null;
  const plan = useMemo(() => (run.report ? markPlan(run.report.annotations, W, H) : null), [run.report, W, H]);
  const [revealed, setRevealed] = useState(run.phase === "done");
  const [callouts, setCallouts] = useState<number[]>(run.phase === "done" ? (plan?.steps.map((s) => s.index) ?? []) : []);
  // marking timeline (same plan the hook used to schedule the hand-off to the chat)
  useEffect(() => {
    if (run.phase !== "marking" || !plan) return;
    setCallouts([]);
    setRevealed(false);
    const timers = plan.steps.map((s) => setTimeout(() => setCallouts((c) => [...c, s.index]), s.calloutAt));
    timers.push(setTimeout(() => setRevealed(true), plan.revealAt));
    return () => timers.forEach(clearTimeout);
  }, [run.phase, plan]);

  const scanning = run.phase === "capturing" || run.phase === "inspecting";

  return (
    <div className="px-3">
      <div
        className="relative w-full overflow-hidden rounded-xl bg-stage ring-1 ring-black/5"
        style={{ aspectRatio: `${W} / ${H}`, maxHeight: "52vh" }}
      >
        {frame ? (
          // eslint-disable-next-line @next/next/no-img-element
          <motion.img
            src={frame}
            alt="Captured frame of the shared tab"
            className="absolute inset-0 h-full w-full object-contain"
            initial={run.phase === "capturing" ? { scale: 1.04, filter: "brightness(1.25) saturate(1.3)" } : false}
            animate={{
              scale: 1,
              filter: run.phase === "inspecting" ? "brightness(0.82) saturate(0.85)" : "brightness(1) saturate(1)",
            }}
            transition={{ duration: 0.7, ease: EASE }}
          />
        ) : (
          <div className="absolute inset-0 skeleton" />
        )}

        {/* final, baked screenshot fades in when the pencil and callouts are done */}
        {finalUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <motion.img
            src={finalUrl}
            alt={`Annotated screenshot: ${run.report?.title ?? ""}`}
            className="absolute inset-0 h-full w-full object-contain"
            initial={{ opacity: 0 }}
            animate={{ opacity: revealed ? 1 : 0, scale: revealed ? [1.015, 1] : 1 }}
            transition={{ duration: 0.8, ease: EASE }}
          />
        ) : null}

        {/* capture: shutter flash */}
        {run.phase === "capturing" ? (
          <motion.div className="absolute inset-0 bg-white" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 0.5 }} />
        ) : null}

        {/* inspect: faint grid + scan line */}
        <AnimatePresence>
          {run.phase === "inspecting" ? (
            <motion.div key="grid" className="stage-grid absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          ) : null}
        </AnimatePresence>
        <AnimatePresence>{scanning ? <ScanLine key="scan" loop={run.phase === "inspecting"} /> : null}</AnimatePresence>
        <AnimatePresence>{scanning ? <Brackets key="brackets" /> : null}</AnimatePresence>

        {/* camera indicator */}
        <AnimatePresence>
          {run.phase === "capturing" ? (
            <motion.span
              key="cam"
              className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2 py-0.5 font-mono text-[10.5px] text-white backdrop-blur"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-danger-solid" /> {W}×{H} captured
            </motion.span>
          ) : null}
        </AnimatePresence>

        {/* mark: stylus traces the AI-detected element, then the comment pops in beside it */}
        {/* with the extension, the stylus draws on the shared tab; here we just wait for the reveal */}
        {run.phase === "marking" && onTab && !revealed ? (
          <motion.div
            className="absolute inset-0 grid place-items-center bg-black/25"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-[12px] font-medium text-white backdrop-blur">
              <Pencil size={13} /> Drawing on the shared tab…
            </span>
          </motion.div>
        ) : null}
        {plan && !onTab && (run.phase === "marking" || run.phase === "done") ? (
          <motion.div className="absolute inset-0" animate={{ opacity: revealed ? 0 : 1 }} transition={{ duration: 0.5 }}>
            <PencilLayer steps={plan.steps} W={W} H={H} active={run.phase === "marking"} />
            {plan.steps.map((s) => (
              <Callout key={s.index} step={s} W={W} H={H} show={callouts.includes(s.index)} fallback={run.instruction} />
            ))}
          </motion.div>
        ) : null}

        {run.phase === "error" ? (
          <motion.div className="absolute inset-0 grid place-items-center bg-danger-solid/15" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Alert size={28} className="text-danger" />
          </motion.div>
        ) : null}

        {run.phase === "done" ? (
          <motion.span
            className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-success-solid px-2 py-0.5 text-[11px] font-semibold text-white shadow"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 500, damping: 22 }}
          >
            <Check size={12} /> Delivered
          </motion.span>
        ) : null}
      </div>
    </div>
  );
}

function ScanLine({ loop }: { loop: boolean }) {
  return (
    <motion.div
      className="pointer-events-none absolute inset-x-0 h-14"
      style={{ top: 0 }}
      initial={{ y: "-60%", opacity: 0 }}
      animate={{ top: ["0%", "100%"], opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ top: { duration: loop ? 1.7 : 1.05, ease: "easeInOut", repeat: loop ? Infinity : 0, repeatType: "reverse" }, opacity: { duration: 0.2 } }}
      aria-hidden="true"
    >
      <div className="stage-scan h-full w-full" />
    </motion.div>
  );
}

function Brackets() {
  const corner = "absolute h-5 w-5 border-accent stage-glow";
  return (
    <motion.div
      className="pointer-events-none absolute"
      initial={{ inset: "-8%", opacity: 0 }}
      animate={{ inset: "3%", opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ type: "spring", stiffness: 220, damping: 22 }}
      aria-hidden="true"
    >
      <span className={`${corner} top-0 left-0 rounded-tl-md border-t-2 border-l-2`} />
      <span className={`${corner} top-0 right-0 rounded-tr-md border-t-2 border-r-2`} />
      <span className={`${corner} bottom-0 left-0 rounded-bl-md border-b-2 border-l-2`} />
      <span className={`${corner} right-0 bottom-0 rounded-br-md border-r-2 border-b-2`} />
    </motion.div>
  );
}

// ------------------------------------------------------------------ pencil + stylus
function PencilLayer({ steps, W, H, active }: { steps: MarkStep[]; W: number; H: number; active: boolean }) {
  const pathRefs = useRef<Map<string, SVGPathElement>>(new Map());
  const stylusRef = useRef<SVGGElement>(null);
  const sw = strokeFor(W, H) * 1.25;
  const L = Math.max(W, H) / 13; // stylus length in image pixels

  // (re)starts cleanly if the effect is re-run, e.g. by React StrictMode in development
  useEffect(() => {
    if (!active) return;
    pathRefs.current.forEach((p) => (p.style.strokeDashoffset = "1"));
    const reduced = prefersReducedMotion();
    const controls: { stop: () => void }[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stylus = stylusRef.current;
    const place = (x: number, y: number, tilt: number, lift: number) => {
      stylus?.setAttribute("transform", `translate(${x} ${y - lift}) rotate(${-52 + tilt})`);
    };

    steps.forEach((s, si) => {
      if (!s.strokes.length) return;
      const per = s.drawMs / s.strokes.length;
      s.strokes.forEach((_, pi) => {
        timers.push(
          setTimeout(() => {
            const path = pathRefs.current.get(`${si}-${pi}`);
            if (!path) return;
            const len = path.getTotalLength();
            if (reduced) {
              path.style.strokeDashoffset = "0";
              return;
            }
            if (stylus) stylus.style.opacity = "1";
            controls.push(
              animate(0, 1, {
                duration: per / 1000,
                ease: [0.45, 0.05, 0.4, 1],
                onUpdate: (v) => {
                  path.style.strokeDashoffset = String(1 - v);
                  const p = path.getPointAtLength(v * len);
                  // a little hand wobble and pressure: the pen lifts slightly at the ends
                  const lift = (1 - Math.sin(Math.PI * v)) * sw * 0.8;
                  place(p.x, p.y, Math.sin(v * 9) * 3, lift);
                },
              }),
            );
          }, s.drawAt + pi * per),
        );
      });
      // lift the stylus off after this annotation
      timers.push(
        setTimeout(() => {
          if (stylus) stylus.style.opacity = "0";
        }, s.drawAt + s.drawMs + 60),
      );
    });
    return () => {
      timers.forEach(clearTimeout);
      controls.forEach((c) => c.stop());
    };
  }, [active, steps, sw]);

  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <filter id="stage-pencil" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale={sw * 0.6} result="d" />
          <feComposite in="d" in2="n" operator="arithmetic" k1="0" k2="1" k3="-0.25" k4="0" />
        </filter>
        <filter id="stage-shadow" x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx={L * 0.05} dy={L * 0.08} stdDeviation={L * 0.05} floodOpacity="0.35" />
        </filter>
      </defs>
      {steps.map((s, si) =>
        s.strokes.map((stroke, pi) => (
          <path
            key={`${si}-${pi}`}
            ref={(el) => {
              if (el) pathRefs.current.set(`${si}-${pi}`, el);
            }}
            d={strokeToPath(stroke)}
            pathLength={1}
            fill="none"
            stroke={s.annotation.color || "#EF4444"}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="1"
            style={{ strokeDashoffset: active ? 1 : 0 }}
            opacity={0.93}
            filter="url(#stage-pencil)"
          />
        )),
      )}
      <g ref={stylusRef} style={{ opacity: 0, transition: "opacity .18s" }} filter="url(#stage-shadow)">
        <Stylus L={L} color={steps.find((s) => s.strokes.length)?.annotation.color || "#EF4444"} />
      </g>
    </svg>
  );
}

/** A coloured pencil drawn along +x with its tip at the origin (rotated into a writing angle). */
function Stylus({ L, color }: { L: number; color: string }) {
  const w = L * 0.13;
  return (
    <g>
      <polygon points={`0,0 ${L * 0.07},${-w * 0.16} ${L * 0.07},${w * 0.16}`} fill={color} />
      <polygon points={`${L * 0.07},${-w * 0.16} ${L * 0.22},${-w / 2} ${L * 0.22},${w / 2} ${L * 0.07},${w * 0.16}`} fill="#e8c9a0" />
      <rect x={L * 0.22} y={-w / 2} width={L * 0.64} height={w} fill={color} />
      <rect x={L * 0.22} y={-w / 2} width={L * 0.64} height={w * 0.3} fill="#fff" opacity={0.28} />
      <rect x={L * 0.22} y={w * 0.22} width={L * 0.64} height={w * 0.28} fill="#000" opacity={0.12} />
      <rect x={L * 0.86} y={-w / 2} width={L * 0.06} height={w} fill="#c9ccd1" />
      <rect x={L * 0.92} y={-w / 2} width={L * 0.08} height={w} rx={w * 0.25} fill="#f3a9b8" />
    </g>
  );
}

// ------------------------------------------------------------------ comment callout
function Callout({ step, W, H, show, fallback }: { step: MarkStep; W: number; H: number; show: boolean; fallback: string }) {
  const a = step.annotation;
  const color = a.color || "#EF4444";
  const text = a.comment?.trim() || fallback;
  const grow = a.annotation_type === "circle" ? (a.x2 - a.x1) * 0.18 : 0;
  const cy = Math.min(90, Math.max(10, (((a.y1 + a.y2) / 2) / H) * 100));
  const right = a.x2 / W < 0.58; // room on the right of the element?
  const pos: React.CSSProperties = right
    ? { left: `calc(${((a.x2 + grow) / W) * 100}% + 10px)`, top: `${cy}%` }
    : { right: `calc(${((W - a.x1 + grow) / W) * 100}% + 10px)`, top: `${cy}%` };
  if (!text) return null;
  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          className="absolute z-10 max-w-[48%] -translate-y-1/2"
          style={pos}
          initial={{ opacity: 0, scale: 0.6, x: right ? -10 : 10 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 24 }}
        >
          {/* tail pointing back at the marked element */}
          <span
            className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 bg-[#0b1a2a] ${right ? "-left-1" : "-right-1"}`}
            style={{ boxShadow: `0 0 0 1px ${color}` }}
          />
          <div
            className="relative flex gap-1.5 rounded-lg bg-[#0b1a2a]/92 px-2 py-1.5 text-[11.5px] leading-snug text-white backdrop-blur"
            style={{ boxShadow: `0 0 0 1px ${color}, 0 8px 22px -8px ${color}` }}
          >
            <span className="mt-px grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold" style={{ background: color }}>
              {step.index}
            </span>
            <span className="min-w-0">
              {a.element_name ? <span className="block text-[10.5px] font-semibold" style={{ color }}>{a.element_name}</span> : null}
              {text}
            </span>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
