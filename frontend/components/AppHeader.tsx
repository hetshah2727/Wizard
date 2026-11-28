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

/** The product mark: a liquid gradient drop with the agent's four voice bars. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span className="mark-drop grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size }} aria-hidden="true" data-testid="brand-mark">
      <span className="flex items-center gap-[2px]">
        {[5, 9, 7, 4].map((h, i) => (
          <i key={i} className="block w-[2px] rounded-full bg-white/95" style={{ height: h * (size / 30) }} />
        ))}
      </span>
    </span>
  );
}

/** One glanceable answer to "is Jarvis on, and what is it doing?" — visible on every page. */
function StatusPill() {
  const a = useAgent();
  const meta = STATE_META[a.agentState] ?? STATE_META.IDLE;
  let label = "Not running";
  let tone = "bg-line-strong";
  let live = false;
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
      live = true;
    }
  }
  return (
    <Link
      href="/dashboard"
      className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-secondary px-3 text-[13px] font-medium text-muted transition-[background-color,color,transform] duration-300 hover:-translate-y-px hover:bg-secondary-hover hover:text-fg"
      data-testid="header-session"
      aria-label={`Jarvis: ${label}`}
    >
      <span className="relative grid h-2.5 w-2.5 place-items-center" aria-hidden="true">
        {live ? <span className={`absolute inset-0 animate-ping rounded-full opacity-50 ${tone}`} /> : null}
        <span className={`relative h-2 w-2 rounded-full transition-colors duration-300 ${tone}`} />
      </span>
      {/* phones: the dot alone (the label is in aria-label), so the bar never overflows */}
      <span key={label} className="fade-up hidden max-w-[11rem] truncate sm:inline">
        {label}
      </span>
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
    <header className="app-header sticky top-0 z-30 px-3 pt-3 sm:px-6 sm:pt-4" data-condensed={scrolled ? "1" : "0"}>
      {/* a floating glass pill, like the tiles in the reference */}
      <div className="bar glass mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-full py-2 pr-2 pl-3 sm:gap-6 sm:pl-4">
        <Link href="/dashboard" className="group flex shrink-0 items-center gap-2.5 rounded-full" aria-label="Jarvis home">
          <span className="transition-transform duration-500 ease-[var(--ease-spring)] group-hover:scale-110 group-hover:rotate-12">
            <BrandMark />
          </span>
          <span className="hidden text-[17px] font-bold tracking-[-0.03em] text-heading min-[400px]:inline">Jarvis</span>
        </Link>
        <nav className="relative flex gap-1" aria-label="Main" ref={nav.ref}>
          <span className="slider-thumb bg-ink" style={nav.style} aria-hidden="true" />
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(n.href + "/");
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`relative z-10 rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-300 ${
                  active ? `text-ink-fg ${nav.placed ? "" : "bg-ink"}` : "text-muted hover:text-heading"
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
