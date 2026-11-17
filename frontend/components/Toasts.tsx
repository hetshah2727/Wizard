"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import type { Toast } from "@/hooks/useVoiceAgent";
import { Alert, Check, X } from "./icons";
import { prefersReducedMotion } from "./motion";

const ACCENT = {
  info: "text-faint",
  success: "text-success",
  warning: "text-warn",
  error: "text-danger",
};
const BAR = {
  info: "bg-line-strong",
  success: "bg-success-solid",
  warning: "bg-warn-solid",
  error: "bg-danger-solid",
};

/** One toast: runs its own timer (paused while hovered or focused) and animates out. */
function ToastItem({ t, onDismiss }: { t: Toast; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const remaining = useRef(t.duration);
  const startedAt = useRef(0);

  const close = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => onDismiss(t.id), prefersReducedMotion() ? 0 : 200);
  };

  useEffect(() => {
    if (paused || leaving) return;
    startedAt.current = Date.now();
    const timer = setTimeout(close, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt.current;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, leaving]);

  return (
    <div
      role={t.level === "error" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto relative overflow-hidden rounded-xl border border-line bg-surface text-sm text-fg transition-[opacity,transform] duration-200 ${
        leaving ? "translate-x-4 opacity-0" : "toast-in"
      }`}
      style={{ boxShadow: "var(--shadow-pop)" }}
      data-testid="toast"
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <span className={`pop mt-0.5 ${ACCENT[t.level]}`}>{t.level === "success" ? <Check /> : <Alert />}</span>
        <div className="min-w-0 flex-1">
          <p className="break-words">{t.message}</p>
          {t.actions?.length ? (
            <div className="mt-2 flex gap-3">
              {t.actions.map((a) =>
                a.href ? (
                  <Link key={a.label} href={a.href} className="text-[13px] font-semibold text-primary hover:underline" onClick={close}>
                    {a.label}
                  </Link>
                ) : (
                  <button
                    key={a.label}
                    className="text-[13px] font-semibold text-primary hover:underline"
                    onClick={() => {
                      a.onClick?.();
                      close();
                    }}
                  >
                    {a.label}
                  </button>
                ),
              )}
            </div>
          ) : null}
        </div>
        <button className="-m-1 rounded p-1 text-faint transition-colors hover:bg-subtle hover:text-fg" onClick={close} aria-label="Dismiss">
          <X size={14} />
        </button>
      </div>
      {/* time left before it goes away; freezes while you hover */}
      <span
        className={`absolute bottom-0 left-0 h-0.5 w-full origin-left opacity-60 ${BAR[t.level]}`}
        style={{ animation: `countdown ${t.duration}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }}
        aria-hidden="true"
      />
    </div>
  );
}

export default function Toasts() {
  const { toasts, dismissToast } = useAgent();
  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 left-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-96"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} t={t} onDismiss={dismissToast} />
      ))}
    </div>
  );
}
