"use client";

import { useAgent } from "@/context/AgentContext";
import { useLocalExtension } from "@/hooks/useEnvironment";
import { useFloating } from "./FloatingWizard";
import { ChevronRight } from "./icons";

function Row({ k, v, tone }: { k: string; v: React.ReactNode; tone?: "ok" | "bad" }) {
  return (
    <>
      <dt className="text-faint">{k}</dt>
      <dd className={tone === "ok" ? "text-success" : tone === "bad" ? "text-danger" : "text-fg"}>{v}</dd>
    </>
  );
}

/** Technical detail for whoever is debugging Wizard — tucked inside Settings, collapsed by default. */
export default function Diagnostics() {
  const a = useAgent();
  const floating = useFloating();
  const pen = useLocalExtension();
  const vision = a.config?.vision;
  return (
    <details className="group collapsible" data-testid="diagnostics">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2 text-[13px] font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="transition-transform duration-200 group-open:rotate-90" />
        System status
      </summary>
      <div className="space-y-4 pt-1 pb-1">
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 gap-y-1 text-xs [&_dd]:break-words">
          <Row k="Microphone" v={`${a.mic.status}${a.mic.status === "active" ? ` · level ${Math.round(a.mic.level * 100)}%` : ""}`} tone={a.mic.status === "active" ? "ok" : a.mic.status === "denied" || a.mic.status === "error" ? "bad" : undefined} />
          <Row k="Connection" v={a.socketStatus} tone={a.socketStatus === "connected" ? "ok" : a.socketStatus === "reconnecting" ? "bad" : undefined} />
          <Row k="Agent state" v={a.agentState} />
          <Row k="Trigger phrase" v={!a.wake.enabled ? "off" : a.listening ? "listening" : "paused"} />
          <Row k="Phrases" v={a.wake.phrases.join(", ") || "—"} />
          <Row k="Speech to text" v={a.config?.stt ? `${a.config.stt.provider} ${a.config.stt.model ?? ""}` : "—"} />
          <Row k="Vision" v={vision ? `${vision.provider} ${vision.model}${vision.available ? "" : ` · ${vision.reason}`}` : "—"} tone={vision ? (vision.available ? "ok" : "bad") : undefined} />
          <Row k="Gemini consent" v={a.cloudConsent ? "given" : "not given"} />
          <Row
            k="Wizard pen"
            v={pen.state === "present" ? `v${pen.version} · ${pen.connected ? "connected" : "not connected"}` : pen.state === "checking" ? "checking…" : "not installed"}
            tone={pen.state === "present" && pen.connected ? "ok" : pen.state === "missing" ? "bad" : undefined}
          />
          <Row
            k="Floating ball"
            v={!floating.supported ? "not supported in this browser (use Chrome or Edge)" : floating.isOpen ? "open" : "closed"}
            tone={floating.isOpen ? "ok" : undefined}
          />
          <Row k="Session" v={a.sessionId ? a.sessionId.slice(0, 12) : "—"} />
        </dl>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Activity</p>
          {a.log.length ? (
            <ul className="max-h-40 space-y-1 overflow-auto font-mono text-[11px] text-muted" data-testid="activity-log">
              {a.log.map((l, i) => (
                <li key={i}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">Events appear here once a session starts.</p>
          )}
        </div>
      </div>
    </details>
  );
}
