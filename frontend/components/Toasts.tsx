"use client";

import Link from "next/link";
import { useAgent } from "@/context/AgentContext";
import { Alert, Check, X } from "./icons";

const ACCENT = {
  info: "text-faint",
  success: "text-success",
  warning: "text-warn",
  error: "text-danger",
};

export default function Toasts() {
  const { toasts, dismissToast } = useAgent();
  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.level === "error" ? "alert" : "status"}
          className="fade-up pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-fg"
          style={{ boxShadow: "var(--shadow-pop)" }}
        >
          <span className={`mt-0.5 ${ACCENT[t.level]}`}>
            {t.level === "success" ? <Check /> : <Alert />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words">{t.message}</p>
            {t.actions?.length ? (
              <div className="mt-2 flex gap-3">
                {t.actions.map((a) =>
                  a.href ? (
                    <Link
                      key={a.label}
                      href={a.href}
                      className="text-[13px] font-semibold text-primary hover:underline"
                      onClick={() => dismissToast(t.id)}
                    >
                      {a.label}
                    </Link>
                  ) : (
                    <button
                      key={a.label}
                      className="text-[13px] font-semibold text-primary hover:underline"
                      onClick={() => {
                        a.onClick?.();
                        dismissToast(t.id);
                      }}
                    >
                      {a.label}
                    </button>
                  ),
                )}
              </div>
            ) : null}
          </div>
          <button className="-m-1 rounded p-1 text-faint hover:text-fg" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
