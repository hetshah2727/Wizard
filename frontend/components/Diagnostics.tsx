"use client";

import { useAgent } from "@/context/AgentContext";
import { useLocalExtension, useOverlayStatus } from "@/hooks/useEnvironment";
import { ChevronRight } from "./icons";

function Row({ k, v, tone }: { k: string; v: React.ReactNode; tone?: "ok" | "bad" }) {
  return (
    <>
      <dt className="text-faint">{k}</dt>
      <dd className={tone === "ok" ? "text-success" : tone === "bad" ? "text-danger" : "text-fg"}>{v}</dd>
    </>
  );
}

/** Technical detail for whoever is debugging Jarvis — collapsed out of everyone else's way. */
export default function Diagnostics() {
  const a = useAgent();
  const overlay = useOverlayStatus(8000);
  const ext = useLocalExtension();
  const vision = a.config?.vision;
  return (
    <details className="group card collapsible" data-testid="diagnostics">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-sm font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <ChevronRight className="transition-transform duration-300 group-open:rotate-90" />
        Diagnostics
      </summary>
      <div className="grid gap-6 border-t border-line p-5 md:grid-cols-2">
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 text-[13px]">
          <Row k="Microphone" v={`${a.mic.status}${a.mic.status === "active" ? ` · level ${Math.round(a.mic.level * 100)}%` : ""}`} tone={a.mic.status === "active" ? "ok" : a.mic.status === "denied" || a.mic.status === "error" ? "bad" : undefined} />
          <Row k="Connection" v={a.socketStatus} tone={a.socketStatus === "connected" ? "ok" : a.socketStatus === "reconnecting" ? "bad" : undefined} />
          <Row k="Agent state" v={a.agentState} />
          <Row k="Trigger phrase" v={!a.wake.enabled ? "off" : a.listening ? "listening" : "paused"} />
          <Row k="Phrases" v={a.wake.phrases.join(", ") || "—"} />
          <Row k="Speech to text" v={a.config?.stt ? `${a.config.stt.provider} ${a.config.stt.model ?? ""}` : "—"} />
          <Row k="Vision" v={vision ? `${vision.provider} ${vision.model}${vision.available ? "" : ` · ${vision.reason}`}` : "—"} tone={vision ? (vision.available ? "ok" : "bad") : undefined} />
          <Row k="Gemini consent" v={a.cloudConsent ? "given" : "not given"} />
          <Row
            k="Assistant (this browser)"
            v={ext.state === "present" ? `v${ext.version} · ${ext.connected ? "connected" : "not connected"}` : ext.state === "checking" ? "checking…" : "not installed"}
            tone={ext.state === "present" && ext.connected ? "ok" : ext.state === "missing" ? "bad" : undefined}
          />
          <Row
            k="Assistants (all browsers)"
            v={overlay ? `${overlay.connected} connected${overlay.versions.length ? ` · v${overlay.versions.join(", v")}` : ""} · current v${overlay.expected_version}` : "—"}
          />
          <Row k="Session" v={a.sessionId ? a.sessionId.slice(0, 12) : "—"} />
        </dl>
        <div>
          <p className="mb-2 text-[13px] font-medium text-muted">Activity</p>
          {a.log.length ? (
            <ul className="max-h-52 space-y-1 overflow-auto font-mono text-xs text-muted" data-testid="activity-log">
              {a.log.map((l, i) => (
                <li key={i}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-faint">Events appear here once a session starts.</p>
          )}
        </div>
      </div>
    </details>
  );
}
