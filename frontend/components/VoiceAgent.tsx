"use client";

import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { secureUrl, useSecureContext } from "@/hooks/useEnvironment";
import { Orb, STATE_META, StepProgress } from "./AgentStatus";
import { StageCard } from "./CaptureStage";
import ScreenshotMessage from "./ScreenshotMessage";
import SessionStart from "./SessionStart";
import { FloatButton } from "./FloatingWizard";
import SettingsPopover from "./SettingsPopover";
import { Alert, Mic, Refresh, Send, Stop, X } from "./icons";
import { useHotkey } from "./motion";

const EXAMPLES = [
  "circle the Save button — it should be bigger",
  "box the error message, the text is cut off",
  "highlight the footer, the spacing is wrong",
  "point at the logo, it should be centred",
];

function ConversationLog({ thinking }: { thinking: boolean }) {
  const { chat, running, run, dismissRun } = useAgent();
  const markingInChat = run?.phase === "marking" && !run.markOnTab;
  const endRef = useRef<HTMLDivElement>(null);
  const [ex, setEx] = useState(0);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [chat.length, thinking, markingInChat]);
  useEffect(() => {
    if (chat.length) return;
    const t = setInterval(() => setEx((i) => (i + 1) % EXAMPLES.length), 4000);
    return () => clearInterval(t);
  }, [chat.length]);

  if (!chat.length && !markingInChat)
    return (
      <div className="px-5 py-10 text-center" data-testid="chat-empty">
        <p className="text-sm text-muted">{running ? "Say “Hey Wizard”, then try:" : "Once you start, try saying:"}</p>
        <p key={ex} className="fade-up mt-2 text-[17px] font-semibold tracking-[-0.01em] text-heading">
          “{EXAMPLES[ex]}”
        </p>
      </div>
    );
  return (
    <div className="max-h-[32rem] space-y-2.5 overflow-y-auto px-5 py-4" aria-live="polite" data-testid="chat-log">
      {chat.map((t) =>
        t.shot ? (
          <div key={t.id} className="flex justify-start">
            <ScreenshotMessage shot={t.shot} animate={Date.now() - t.at < 8000} />
          </div>
        ) : (
          <div key={t.id} className={`flex ${t.role === "user" ? "slide-in-right justify-end" : "slide-in-left justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-[20px] px-4 py-2.5 text-sm ${
                t.role === "user" ? "bubble-user rounded-br-md" : "bubble-agent rounded-bl-md text-fg"
              }`}
            >
              {t.text}
            </div>
          </div>
        ),
      )}
      {markingInChat ? (
        <StageCard run={run} onDismiss={dismissRun} compact />
      ) : thinking ? (
        <div className="slide-in-left flex justify-start" data-testid="typing">
          <div className="typing bubble-agent rounded-[20px] rounded-bl-md px-4 py-3 text-faint" aria-label="Wizard is working">
            <i />
            <i />
            <i />
          </div>
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}

/** What the user can do right now, in one sentence. */
function nextStep(a: ReturnType<typeof useAgent>): string {
  if (!a.running) return "Click Start session — pick the tab you’re testing and allow the microphone. That’s all.";
  if (a.socketStatus !== "connected" && a.agentState !== "ERROR") return "Connecting to Wizard…";
  switch (a.agentState) {
    case "IDLE":
      return "Getting speech recognition ready…";
    case "WAITING_FOR_WAKE_WORD":
    case "COMPLETED":
      return a.wake.enabled
        ? "Say “Hey Wizard”, then describe the problem."
        : "Click the mic button or type what’s wrong.";
    case "RECORDING":
      if (a.draft) return "Your turn — say “save it”, or describe another change.";
      return a.followup ? "Your turn — no need to say “Hey Wizard”." : "Speak now. I’ll stop when you pause.";
    case "AWAITING_CONFIRMATION":
      return "Say “save it”, or adjust the markup below and click Save.";
    case "ERROR":
      return a.detail || "Something went wrong.";
    default:
      return "Hang on — this takes a few seconds.";
  }
}

/** Inline problem + the button that fixes it. */
function Problem() {
  const a = useAgent();
  const secure = useSecureContext();
  const [since, setSince] = useState<number | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    if (a.running && a.socketStatus === "reconnecting") {
      setSince((s) => s ?? Date.now());
      const t = setInterval(() => tick((n) => n + 1), 1000);
      return () => clearInterval(t);
    }
    setSince(null);
  }, [a.running, a.socketStatus]);

  let text: string | null = null;
  let fix: React.ReactNode = null;
  if (!secure) {
    text = "The microphone and screen sharing only work on the secure version of this page.";
    const href = secureUrl();
    fix = href ? (
      <a className="btn-primary btn-sm" href={href}>
        Open secure version
      </a>
    ) : null;
  } else if (a.running && a.socketStatus === "reconnecting") {
    const waited = since ? Math.floor((Date.now() - since) / 1000) : 0;
    text = `Can’t reach Wizard — retrying automatically${waited ? ` (${waited}s)` : ""}.`;
    fix =
      waited >= 10 ? (
        <button className="btn-secondary btn-sm" onClick={a.retryConnection}>
          <Refresh size={14} /> Retry now
        </button>
      ) : null;
  } else if (a.mic.error) {
    text = a.mic.status === "denied" ? "Microphone blocked. Click the lock icon in the address bar, allow it, then restart the session." : a.mic.error;
  } else if (a.running && a.agentState === "ERROR") {
    text = a.detail || "Something went wrong.";
    fix = (
      <button className="btn-secondary btn-sm" onClick={a.cancel}>
        Try again
      </button>
    );
  }
  if (!text) return null;
  return (
    <div role="alert" className="fade-up flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm text-fg" data-testid="problem">
      <Alert className="shrink-0 text-danger" />
      <span className="min-w-0 flex-1">{text}</span>
      {fix}
    </div>
  );
}

export default function VoiceAgent() {
  const a = useAgent();
  const [text, setText] = useState("");

  const meta = STATE_META[a.agentState] ?? STATE_META.IDLE;
  const recording = a.agentState === "RECORDING";
  const busy = a.running && !!meta.busy && !recording;
  const mood = !a.running ? "off" : a.socketStatus !== "connected" && a.agentState !== "ERROR" ? "think" : meta.mood;
  const status = !a.running ? "Not started" : a.socketStatus === "connecting" ? "Connecting" : meta.label;
  const canRecord =
    a.running && (a.listening || a.agentState === "AWAITING_CONFIRMATION" || a.agentState === "WAITING_FOR_WAKE_WORD");
  const inputRef = useRef<HTMLInputElement>(null);
  const inputLocked = !a.running || busy || recording;
  // "/" jumps to the command box
  useHotkey(
    "/",
    (e) => {
      e.preventDefault();
      inputRef.current?.focus();
    },
    !inputLocked,
  );
  const level = a.running && a.mic.status === "active" ? a.mic.level : undefined;
  const orb = <Orb mood={mood} voice={a.speechActive} speaking={a.voice.speaking} level={level} size={52} />;

  if (!a.running) return <SessionStart />;

  return (
    <div className="flex min-w-0 flex-col" aria-labelledby="session-title" data-testid="session-card">
      <div className="flex flex-wrap items-center gap-4 px-5 py-5 sm:px-6">
        {/* the orb doubles as a push-to-talk button once a session is live */}
        {recording ? (
          <button type="button" className="orb-button" onClick={a.recordStop} aria-label="Finish speaking" title="Finish speaking">
            {orb}
          </button>
        ) : canRecord ? (
          <button type="button" className="orb-button" onClick={a.recordStart} aria-label="Talk to Wizard" title="Talk to Wizard">
            {orb}
          </button>
        ) : (
          orb
        )}
        <div className="min-w-0 flex-1 basis-48">
          <h2 id="session-title" className="text-title" aria-live="polite" data-testid="session-status">
            <span key={status} className="fade-up inline-block">
              {status}
            </span>
          </h2>
          <p key={nextStep(a)} className="fade-up text-[13px] text-faint" data-testid="next-step">
            {nextStep(a)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <FloatButton />
          <button className="btn-secondary btn-sm" onClick={a.stop}>
            <Stop size={13} /> Stop
          </button>
          <SettingsPopover />
        </div>
      </div>

      <div className="space-y-3 px-5 empty:hidden">
        <Problem />
        {busy ? <StepProgress state={a.agentState} /> : null}
        {a.running && a.models?.loading ? (
          <p className="text-xs text-faint">First start downloads the speech model — this can take a few minutes.</p>
        ) : null}
      </div>

      <div className="mt-4 flex-1 border-t border-line">
        <ConversationLog thinking={busy} />
        {a.command ? (
          <p key={a.command.annotation_type + (a.command.target ?? "")} className="fade-up border-t border-line px-5 py-2 text-xs text-faint" data-testid="understood">
            Understood: <span className="text-muted">{a.command.annotation_type}</span>
            {a.command.target ? (
              <>
                {" "}
                · <span className="text-muted">{a.command.target}</span>
              </>
            ) : null}
            {a.command.requested_change ? (
              <>
                {" "}
                → <span className="text-muted">{a.command.requested_change}</span>
              </>
            ) : null}
          </p>
        ) : null}
      </div>

      <form
        className="m-3 flex items-center gap-2 rounded-full border border-line bg-secondary p-1.5 backdrop-blur-xl transition-[box-shadow,border-color] duration-300 focus-within:border-accent/50 focus-within:shadow-[0_0_0_4px_rgb(91_91_246/0.12)]"
        onSubmit={(e) => {
          e.preventDefault();
          a.sendText(text);
          setText("");
        }}
      >
        {a.running ? (
          recording ? (
            <button type="button" className="btn-icon pop relative bg-accent text-accent-fg hover:bg-accent-hover hover:text-accent-fg" onClick={a.recordStop} aria-label="Stop recording">
              <span className="absolute inset-0 animate-ping rounded-full bg-accent/40" aria-hidden="true" />
              <Stop size={14} />
            </button>
          ) : (
            <button type="button" className="btn-icon" onClick={a.recordStart} disabled={!canRecord} aria-label="Record a command">
              <Mic />
            </button>
          )
        ) : null}
        <label htmlFor="command-input" className="sr-only">
          Type a command
        </label>
        <input
          id="command-input"
          ref={inputRef}
          className="input border-transparent bg-transparent shadow-none backdrop-blur-none focus:border-transparent focus:bg-transparent focus:ring-0"
          placeholder={
            !a.running
              ? "Start a session to type a command"
              : recording
                ? "Listening… press stop to type instead"
                : busy
                  ? "Working on it…"
                  : "Or type what’s wrong…"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          disabled={inputLocked}
        />
        {!inputLocked && !text ? (
          <kbd className="pointer-events-none hidden rounded border border-line bg-subtle px-1.5 py-px font-sans text-[11px] text-faint sm:inline" aria-hidden="true">
            /
          </kbd>
        ) : null}
        {busy || recording ? (
          <button type="button" className="btn-ghost btn-sm fade-up" onClick={a.cancel}>
            <X size={14} /> Cancel
          </button>
        ) : null}
        <button
          className={`btn-icon ${text.trim() && !inputLocked ? "bg-[image:var(--grad-action)] text-white shadow-[var(--glow)] hover:text-white" : ""}`}
          disabled={inputLocked || !text.trim()}
          aria-label="Send command"
        >
          <Send className={`transition-transform duration-300 ${text.trim() && !inputLocked ? "translate-x-px -translate-y-px" : ""}`} />
        </button>
      </form>
    </div>
  );
}
