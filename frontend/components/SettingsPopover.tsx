"use client";

import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { api } from "@/services/api";
import Diagnostics from "./Diagnostics";
import { Lock, Settings } from "./icons";

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-fg">{label}</p>
        {hint ? <p className="text-xs text-muted">{hint}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-300 active:[&>span]:w-5 ${checked ? "bg-accent" : "bg-line-strong"}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[transform,width] duration-300 ease-[var(--ease-spring)] ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

/** Settings live behind one gear button instead of crowding the session card. */
export default function SettingsPopover() {
  const a = useAgent();
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false); // deployed with a password: offer Sign out
  useEffect(() => {
    if (!open) return;
    api.authStatus().then((s) => setLocked(s.required), () => setLocked(false));
  }, [open]);
  const ref = useRef<HTMLDivElement>(null);
  const vision = a.config?.vision;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        className="btn-icon"
        aria-label="Session settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Settings className={`transition-transform duration-500 ease-[var(--ease-out)] ${open ? "rotate-90" : ""}`} />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Session settings"
          className="menu-in absolute top-11 right-0 z-40 max-h-[min(36rem,calc(100vh-6rem))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-3xl glass-strong p-4"
          style={{ boxShadow: "var(--shadow-pop)" }}
        >
          <p className="mb-1 text-[13px] font-semibold text-fg">Settings</p>
          <div className="divide-y divide-line">
            <Toggle
              checked={a.wake.enabled}
              onChange={a.setWakeEnabled}
              label="Listen for “Hey Wizard”"
              hint="Off: use the mic button or type instead."
            />
            <Toggle
              checked={a.voice.enabled}
              onChange={a.voice.setEnabled}
              label="Spoken replies"
              hint="Wizard answers out loud and waits for your reply."
            />
            <Toggle
              checked={a.cloudConsent}
              onChange={a.setCloudConsent}
              label="Let Gemini see screenshots"
              hint={
                vision && !vision.available
                  ? `Unavailable right now: ${vision.reason}`
                  : "Finds the element you describe. Screenshots only, never audio."
              }
            />
          </div>
          <p className="mt-2 text-xs text-faint">
            Speech recognition:{" "}
            {a.config?.stt?.provider === "groq" ? "Groq (only what you say after “Hey Wizard”)" : "on this server"}.
          </p>
          <div className="mt-3 border-t border-line pt-1">
            <Diagnostics />
          </div>
          {locked ? (
            <button
              type="button"
              className="btn-ghost btn-sm mt-2 w-full"
              onClick={async () => {
                if (a.running) a.stop();
                await api.logout().catch(() => undefined);
                window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/login`);
              }}
            >
              <Lock size={13} /> Sign out
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
