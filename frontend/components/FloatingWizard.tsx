"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAgent } from "@/context/AgentContext";
import { usePenOnTab } from "@/hooks/useEnvironment";
import { assetUrl } from "@/services/api";
import { Orb, STATE_META } from "./AgentStatus";
import { StageCard } from "./CaptureStage";
import { Check, Mic, Stop, X } from "./icons";

/**
 * The agent ball over the tab you're sharing, with no extension.
 *
 * A web page can't draw inside another site's tab (that's what the old extension was for). Chrome
 * and Edge (116+) do let a page open a Document Picture-in-Picture window: a small always-on-top
 * window the page fills with its own HTML. Wizard renders its ball, status and conversation there,
 * through a React portal, so it is the same live agent state as the main tab, not a copy.
 *
 * It is a separate window, so it never appears in the tab-capture frames Wizard screenshots.
 */

interface DocumentPictureInPicture {
  requestWindow(opts?: { width?: number; height?: number; disallowReturnToOpener?: boolean }): Promise<Window>;
  readonly window: Window | null;
}

function pipApi(): DocumentPictureInPicture | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture ?? null;
}

interface FloatingCtx {
  /** this browser can float the ball (Chrome / Edge 116+ on desktop) */
  supported: boolean;
  isOpen: boolean;
  /** Opens the floating ball. Call it straight from a click: browsers only allow it then. */
  open: () => Promise<boolean>;
  close: () => void;
}

const Ctx = createContext<FloatingCtx>({ supported: false, isOpen: false, open: async () => false, close: () => {} });
export const useFloating = () => useContext(Ctx);

/** Copy the app's styles, font and theme into the floating window so it looks like the app. */
function adoptStyles(target: Window) {
  const doc = target.document;
  doc.documentElement.className = document.documentElement.className; // next/font variable
  doc.documentElement.lang = document.documentElement.lang || "en";
  doc.title = "Wizard";
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const style = doc.createElement("style");
      style.textContent = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join("\n");
      doc.head.appendChild(style);
    } catch {
      // cross-origin sheet: link it instead of reading it
      if (sheet.href) {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        doc.head.appendChild(link);
      }
    }
  }
  doc.body.className = "min-h-screen overflow-hidden font-sans antialiased";
}

export function FloatingProvider({ children }: { children: ReactNode }) {
  const a = useAgent();
  const [win, setWin] = useState<Window | null>(null);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(!!pipApi() && window.isSecureContext), []);

  const open = useCallback(async () => {
    const api = pipApi();
    if (!api) return false;
    if (api.window) {
      setWin(api.window);
      return true;
    }
    try {
      // requestWindow is called synchronously here, inside the caller's click
      const w = await api.requestWindow({ width: 300, height: 420 });
      adoptStyles(w);
      w.addEventListener("pagehide", () => setWin(null), { once: true });
      setWin(w);
      return true;
    } catch {
      return false; // no user activation left, or the browser refused: the app shows a button to retry
    }
  }, []);

  const close = useCallback(() => {
    pipApi()?.window?.close();
    setWin(null);
  }, []);

  // the ball goes away with the session
  const wasRunning = useRef(a.running);
  useEffect(() => {
    if (wasRunning.current && !a.running) close();
    wasRunning.current = a.running;
  }, [a.running, close]);

  return (
    <Ctx.Provider value={{ supported, isOpen: !!win, open, close }}>
      {children}
      {win ? createPortal(<FloatingPanel />, win.document.body) : null}
    </Ctx.Provider>
  );
}

/** What the user can do right now, in a few words. */
function hint(a: ReturnType<typeof useAgent>): string {
  if (a.socketStatus !== "connected" && a.agentState !== "ERROR") return "Connecting…";
  switch (a.agentState) {
    case "WAITING_FOR_WAKE_WORD":
    case "COMPLETED":
      return a.wake.enabled ? "Say “Hey Wizard”, then the problem." : "Tap the ball and speak.";
    case "RECORDING":
      return a.draft ? "Say “save it”, or describe another change." : "Speak now. I stop when you pause.";
    case "AWAITING_CONFIRMATION":
      return "Say “save it”, or save it here.";
    case "ERROR":
      return a.detail || "Something went wrong.";
    default:
      return "Hang on, a few seconds…";
  }
}

function FloatingPanel() {
  const a = useAgent();
  const endRef = useRef<HTMLDivElement>(null);
  const meta = STATE_META[a.agentState] ?? STATE_META.IDLE;
  const recording = a.agentState === "RECORDING";
  const busy = !!meta.busy && !recording;
  const mood = a.socketStatus !== "connected" && a.agentState !== "ERROR" ? "think" : meta.mood;
  const canRecord = a.listening || a.agentState === "AWAITING_CONFIRMATION" || a.agentState === "WAITING_FOR_WAKE_WORD";
  const level = a.mic.status === "active" ? a.mic.level : undefined;
  const recent = a.chat.slice(-12);
  // while Wizard captures and marks, the ball shows the pencil run on the frozen tab; once it's
  // delivered, the chat (with the marked screenshot) comes back and the agent asks to save
  // The pencil always plays here, so it works for everyone; with the Wizard pen installed it also
  // draws on the shared tab itself, at the same time.
  const penOnTab = usePenOnTab();
  const marking = !!a.run && a.run.phase !== "done";
  const tip = penOnTab && a.run?.phase === "marking" ? "Marking it here and on your tab…" : hint(a);
  const label = a.agentState === "WAITING_FOR_WAKE_WORD" ? (a.wake.enabled ? "Listening" : "Ready") : meta.label;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [a.chat.length, busy, marking]);

  const orbAt = (size: number) => <Orb mood={mood} voice={a.speechActive} speaking={a.voice.speaking} level={level} size={size} />;
  const talk = (size: number) =>
    recording ? (
      <button type="button" className="orb-button" onClick={a.recordStop} aria-label="Finish speaking" title="Finish speaking">
        {orbAt(size)}
      </button>
    ) : canRecord ? (
      <button type="button" className="orb-button" onClick={a.recordStart} aria-label="Talk to Wizard" title="Tap to talk">
        {orbAt(size)}
      </button>
    ) : (
      orbAt(size)
    );

  return (
    <div className="flex h-screen flex-col gap-2.5 p-2.5" data-testid="floating-wizard">
      {marking ? (
        <section className="glass fade-up flex items-center gap-3 rounded-[22px] px-3 py-2.5" aria-live="polite">
          {talk(42)}
          <div className="min-w-0">
            <p key={label} className="fade-up truncate text-[14px] font-bold tracking-[-0.02em] text-heading">
              {label}
            </p>
            <p className="truncate text-[12px] text-muted">{tip}</p>
          </div>
        </section>
      ) : (
        <section className="glass flex flex-col items-center rounded-[26px] px-4 pt-5 pb-4 text-center" aria-live="polite">
          {talk(76)}
          <p className="text-eyebrow mt-4">Wizard</p>
          <p key={label} className="fade-up mt-0.5 text-[16px] font-bold tracking-[-0.02em] text-heading">
            {label}
          </p>
          <p key={tip} className="fade-up mt-0.5 text-[12.5px] text-muted">
            {tip}
          </p>
          {busy && meta.step ? (
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-subtle" role="progressbar" aria-label={meta.label} aria-valuemin={0} aria-valuemax={5} aria-valuenow={meta.step}>
              <div className="progress-fill h-full rounded-full transition-[width] duration-700" style={{ width: `${(meta.step / 5) * 100}%` }} />
            </div>
          ) : null}
        </section>
      )}

      {marking && a.run ? (
        <section className="fade-up min-h-0 flex-1 overflow-y-auto" aria-label="Marking the bug">
          <StageCard run={a.run} onDismiss={a.dismissRun} compact />
        </section>
      ) : (
      <section className="glass min-h-0 flex-1 space-y-2 overflow-y-auto rounded-[22px] p-2.5" aria-label="Conversation">
        {recent.length ? (
          recent.map((t) =>
            t.shot ? (
              <a
                key={t.id}
                href={assetUrl(t.shot.annotatedUrl)}
                target="_blank"
                rel="noreferrer"
                className="slide-in-left lift block overflow-hidden rounded-2xl border border-line bg-surface"
                title="Open the annotated screenshot"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assetUrl(t.shot.annotatedUrl)} alt={`Annotated: ${t.shot.title}`} className="block w-full" />
                <span className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11.5px]">
                  <span className="truncate font-semibold text-heading">{t.shot.title}</span>
                  <span className="shrink-0 text-faint">
                    {t.shot.status === "saved" ? "Saved" : t.shot.status === "discarded" ? "Discarded" : "Draft"}
                  </span>
                </span>
              </a>
            ) : (
              <div key={t.id} className={`flex ${t.role === "user" ? "slide-in-right justify-end" : "slide-in-left justify-start"}`}>
                <p
                  className={`max-w-[88%] rounded-[16px] px-3 py-1.5 text-[12.5px] leading-snug ${
                    t.role === "user" ? "bubble-user rounded-br-md" : "bubble-agent rounded-bl-md text-fg"
                  }`}
                >
                  {t.text}
                </p>
              </div>
            ),
          )
        ) : (
          <p className="px-2 py-6 text-center text-[12.5px] text-faint">
            Try: “Hey Wizard, circle the Save button, it should be bigger.”
          </p>
        )}
        {busy ? (
          <div className="slide-in-left flex">
            <span className="typing bubble-agent rounded-[16px] rounded-bl-md px-3 py-2 text-faint" aria-label="Wizard is working">
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : null}
        <div ref={endRef} />
      </section>
      )}

      {a.draft ? (
        <div className="fade-up flex gap-2">
          <button className="btn-primary btn-sm flex-1" disabled={a.saving} onClick={() => void a.saveDraft()}>
            <Check size={14} /> {a.saving ? "Saving…" : "Save report"}
          </button>
          <button className="btn-secondary btn-sm" disabled={a.saving} onClick={() => void a.discardDraft()} aria-label="Discard draft">
            <X size={14} />
          </button>
        </div>
      ) : recording ? (
        <button className="btn-secondary btn-sm fade-up" onClick={a.recordStop}>
          <Stop size={12} /> Done speaking
        </button>
      ) : canRecord ? (
        <button className="btn-secondary btn-sm fade-up" onClick={a.recordStart}>
          <Mic size={13} /> Tap to talk
        </button>
      ) : null}
    </div>
  );
}

/** Opens (or re-opens) the floating ball; shown in the app while a session runs and it's closed. */
export function FloatButton({ className = "" }: { className?: string }) {
  const a = useAgent();
  const f = useFloating();
  if (!f.supported || f.isOpen || !a.running) return null;
  return (
    <button className={`btn-primary btn-sm attention ${className}`} onClick={() => void f.open()} data-testid="float-ball">
      <span className="mark-drop h-3.5 w-3.5 rounded-full" aria-hidden="true" /> Float over my tab
    </button>
  );
}
