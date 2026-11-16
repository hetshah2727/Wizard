"use client";

import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import AgentStatus, { PipelineSteps } from "./AgentStatus";

function MicIndicator({ level, active, recording }: { level: number; active: boolean; recording: boolean }) {
  const color = recording ? "text-red-500" : active ? "text-emerald-500" : "text-slate-300";
  return (
    <div className={`relative grid h-20 w-20 shrink-0 place-items-center ${color}`}>
      {active ? <span className="pulse-ring absolute inset-2 rounded-full opacity-30" /> : null}
      <span
        className="absolute inset-1 rounded-full bg-current opacity-15 transition-transform duration-100"
        style={{ transform: `scale(${0.75 + level * 0.5})` }}
      />
      <span className={`relative grid h-12 w-12 place-items-center rounded-full ${active ? "bg-current" : "bg-slate-200"}`}>
        <svg viewBox="0 0 24 24" className="h-6 w-6 text-white" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z" />
          <path d="M19 11a7 7 0 0 1-14 0M12 18v3" />
        </svg>
      </span>
    </div>
  );
}

function LevelBars({ level, on }: { level: number; on: boolean }) {
  return (
    <div className="flex h-6 items-end gap-0.5" aria-hidden>
      {Array.from({ length: 12 }).map((_, i) => {
        const threshold = (i + 1) / 13;
        const lit = on && level > threshold * 0.8;
        return (
          <span
            key={i}
            className={`w-1 rounded-sm ${lit ? (i > 9 ? "bg-red-500" : i > 6 ? "bg-amber-400" : "bg-emerald-500") : "bg-slate-200"}`}
            style={{ height: `${30 + i * 6}%` }}
          />
        );
      })}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${checked ? "bg-brand-600" : "bg-slate-300"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${checked ? "left-4.5" : "left-0.5"}`} />
      </button>
      <span className="text-sm">
        <span className="font-medium text-slate-800">{label}</span>
        {hint ? <span className="block text-xs text-slate-500">{hint}</span> : null}
      </span>
    </label>
  );
}

function ConversationLog() {
  const { chat } = useAgent();
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // braces matter: newer browsers return a Promise from scrollIntoView(), and an effect
    // must return nothing or a cleanup function
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [chat.length]);
  if (!chat.length)
    return <p className="px-4 py-3 text-sm text-slate-500">Your instructions and the agent&apos;s replies appear here.</p>;
  return (
    <div className="max-h-64 space-y-2 overflow-y-auto px-4 py-3">
      {chat.map((t) => (
        <div key={t.id} className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}>
          <div
            className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
              t.role === "user" ? "rounded-br-sm bg-brand-600 text-white" : "rounded-bl-sm bg-slate-100 text-slate-900"
            }`}
          >
            {t.role === "agent" ? <span className="mr-1">🤖</span> : null}
            {t.text}
            {t.meta ? <span className="ml-2 text-[10px] opacity-60">{t.meta}</span> : null}
          </div>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}

export default function VoiceAgent() {
  const a = useAgent();
  const [text, setText] = useState("");
  const recording = a.agentState === "RECORDING";
  const micOn = a.mic.status === "active";
  const vision = a.config?.vision;
  const modelsLoading = a.models?.loading || (a.running && a.agentState === "IDLE" && a.socketStatus === "connected");

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Voice agent</h2>
          <p className="text-sm text-slate-500">
            Wake word, voice activity detection and transcription run locally on your machine.
          </p>
        </div>
        <div className="flex gap-2">
          {a.running ? (
            <button className="btn-secondary" onClick={a.stop}>
              ■ Stop agent
            </button>
          ) : (
            <button className="btn-primary" onClick={() => void a.start()}>
              ▶ Start agent
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-5">
        <MicIndicator level={a.mic.level} active={micOn && a.running} recording={recording} />
        <div className="min-w-0 flex-1 space-y-2">
          <AgentStatus state={a.agentState} detail={a.detail} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="flex items-center gap-2">
              Mic:
              <b className={micOn ? "text-emerald-600" : a.mic.status === "denied" ? "text-red-600" : "text-slate-600"}>
                {a.mic.status}
              </b>
              <LevelBars level={a.mic.level} on={micOn} />
            </span>
            <span>
              Backend: <b className={a.socketStatus === "connected" ? "text-emerald-600" : "text-slate-600"}>{a.socketStatus}</b>
            </span>
            <span>
              Wake word:{" "}
              <b className={a.wake.justDetected ? "text-brand-600" : a.listening ? "text-emerald-600" : "text-slate-600"}>
                {a.wake.justDetected ? "detected!" : !a.wake.enabled ? "off" : a.listening ? "listening" : "paused"}
              </b>
            </span>
            {a.speechActive ? <span className="font-semibold text-red-600">● speech detected</span> : null}
          </div>
          {a.mic.error ? <p className="text-sm text-red-600">{a.mic.error}</p> : null}
          {modelsLoading ? (
            <p className="text-xs text-amber-700">
              Loading local speech models… the first run downloads the Whisper model, which can take a few minutes.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          {recording ? (
            <button className="btn-danger" onClick={a.recordStop}>
              ■ Stop recording
            </button>
          ) : (
            <button
              className="btn-secondary"
              disabled={!a.running || !a.listening && a.agentState !== "AWAITING_CONFIRMATION" && a.agentState !== "WAITING_FOR_WAKE_WORD"}
              onClick={a.recordStart}
              title="Use this if the wake word is not recognised"
            >
              🎙 Record command
            </button>
          )}
          <button className="btn-ghost" disabled={!a.running} onClick={a.cancel}>
            Cancel
          </button>
        </div>
      </div>

      <div className="mt-4">
        <PipelineSteps state={a.agentState} />
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="label mb-1">Current transcription</div>
          {a.transcript ? (
            <>
              <p className="text-[15px] leading-relaxed text-slate-900">“{a.transcript.text || "…"}”</p>
              <p className="mt-1 text-xs text-slate-500">
                {a.transcript.language === "typed"
                  ? "typed command"
                  : `lang ${a.transcript.language} · ${a.transcript.processingSeconds.toFixed(2)}s · ${
                      a.transcript.provider === "groq" ? "Groq Whisper" : "local Whisper"
                    }`}
              </p>
            </>
          ) : recording ? (
            <div className="flex h-8 items-end gap-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <span key={i} className="eq-bar h-full w-1.5 rounded bg-red-400" style={{ animationDelay: `${i * 0.12}s` }} />
              ))}
              <span className="ml-2 self-center text-sm text-slate-500">Listening…</span>
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              {a.wake.phrases.length ? (
                <>
                  Say <b>“{a.wake.phrases[0]}”</b>, then e.g. “Capture this screen and circle the login button. It should
                  be green.”
                </>
              ) : (
                "Start the agent to begin."
              )}
            </p>
          )}
        </div>
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="label mb-1">Understood command</div>
          {a.command ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
              <dt className="text-slate-500">Intent</dt>
              <dd className="font-mono text-xs leading-5 text-slate-900">{a.command.intent}</dd>
              <dt className="text-slate-500">Target</dt>
              <dd className="text-slate-900">{a.command.target ?? (a.command.deictic ? "(pointed at — resolved by vision)" : "—")}</dd>
              <dt className="text-slate-500">Change</dt>
              <dd className="text-slate-900">{a.command.requested_change ?? "—"}</dd>
              <dt className="text-slate-500">Shape</dt>
              <dd className="text-slate-900">{a.command.annotation_type}</dd>
            </dl>
          ) : (
            <p className="text-sm text-slate-500">Parsed intent, target and requested change appear here.</p>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
          <span className="label">Conversation</span>
          <span className="text-[11px] text-slate-400">
            {a.voice.speaking ? "🔊 agent speaking…" : a.followup && recording ? "🎙 waiting for your reply (no wake word)" : ""}
          </span>
        </div>
        <ConversationLog />
      </div>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          a.sendText(text);
          setText("");
        }}
      >
        <input
          className="input"
          placeholder="Or type a command — e.g. “circle the signup link, it should be bigger”"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          disabled={!a.running}
        />
        <button className="btn-secondary" disabled={!a.running || !text.trim()}>
          Send
        </button>
      </form>

      <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
        <Toggle
          checked={a.wake.enabled}
          onChange={a.setWakeEnabled}
          label="Wake word detection"
          hint={a.wake.phrases.length ? `Active phrases: ${a.wake.phrases.join(", ")}` : undefined}
        />
        <Toggle
          checked={a.voice.enabled}
          onChange={a.voice.setEnabled}
          label="Voice replies"
          hint={
            a.config?.tts?.available
              ? `Agent talks back with Groq ${a.config.tts.model.split("/").pop()} and listens for your answer.`
              : "Agent talks back with the browser voice and listens for your answer."
          }
        />
        <div className="text-sm">
          <span className="font-medium text-slate-800">Speech-to-text</span>
          <span className="block text-xs text-slate-500">
            {a.config?.stt?.provider === "groq"
              ? `Groq ${a.config.stt.model} (only your instruction after the wake word is sent; local Whisper fallback)`
              : `Local faster-whisper ${a.config?.whisper_model ?? ""}`}
          </span>
        </div>
        <Toggle
          checked={a.cloudConsent}
          onChange={a.setCloudConsent}
          label={`Allow sending screenshots to ${vision?.provider === "gemini" ? "Google Gemini" : "the vision provider"}`}
          hint={
            vision
              ? vision.available
                ? `Model: ${vision.model}. Only captured screenshots are sent — never audio.`
                : `Unavailable: ${vision.reason}`
              : "Required to auto-locate elements with cloud AI."
          }
        />
      </div>
    </section>
  );
}
