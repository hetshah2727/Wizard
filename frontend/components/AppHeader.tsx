"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { STATE_META } from "./AgentStatus";
import { useSlidingThumb } from "./motion";

const NAV = [
  { href: "/dashboard", label: "Capture" },
  { href: "/reports", label: "Reports" },
];
const LOGO = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/oeti-logo.png`;

/** One glanceable answer to "is Jarvis on, and what is it doing?" — visible on every page. */
function StatusPill() {
  const a = useAgent();
  const meta = STATE_META[a.agentState] ?? STATE_META.IDLE;
  let label = "Not running";
  let tone = "bg-line-strong";
  if (a.running) {
    if (a.socketStatus !== "connected") {
      label = a.socketStatus === "reconnecting" ? "Reconnecting" : "Connecting";
      tone = "bg-warn-solid";
    } else if (a.agentState === "ERROR") {
      label = "Needs attention";
      tone = "bg-danger-solid";
    } else {
      label = a.agentState === "WAITING_FOR_WAKE_WORD" ? (a.wake.enabled ? "Listening" : "Ready") : meta.label;
      tone = meta.busy ? "bg-accent" : a.agentState === "AWAITING_CONFIRMATION" ? "bg-warn-solid" : "bg-success-solid";
    }
  }
  return (
    <Link
      href="/dashboard"
      className="ml-auto inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-2.5 text-[13px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg sm:px-3"
      data-testid="header-session"
      aria-label={`Jarvis: ${label}`}
    >
      <span className={`h-2 w-2 rounded-full transition-colors duration-300 ${tone}`} aria-hidden="true" />
      {/* phones: the dot alone (the label is in aria-label), so the bar never overflows */}
      <span className="hidden max-w-[11rem] truncate sm:inline">{label}</span>
    </Link>
  );
}

export default function AppHeader() {
  const pathname = usePathname();
  const nav = useSlidingThumb<HTMLElement>('[aria-current="page"]', pathname);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header
      className="app-header sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-md transition-shadow duration-300"
      data-condensed={scrolled ? "1" : "0"}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-8 sm:px-6">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5" aria-label="Jarvis home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO} alt="" width={28} height={28} className="h-7 w-7" data-testid="brand-logo" />
          <span className="text-[16px] font-semibold tracking-[-0.01em] text-heading">Jarvis</span>
        </Link>
        <nav className="relative flex gap-1" aria-label="Main" ref={nav.ref}>
          <span className="slider-thumb bg-subtle" style={nav.style} aria-hidden="true" />
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(n.href + "/");
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`relative z-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-200 ${
                  active ? "text-heading" : "text-faint hover:text-fg"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <StatusPill />
      </div>
    </header>
  );
}
