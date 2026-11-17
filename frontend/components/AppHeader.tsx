"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import AgentStatus from "./AgentStatus";
import { useSlidingThumb } from "./motion";

const NAV = [
  { href: "/dashboard", label: "Capture" },
  { href: "/reports", label: "Reports" },
];
const LOGO = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/oeti-logo.png`;

export default function AppHeader() {
  const pathname = usePathname();
  const agent = useAgent();
  const onDashboard = pathname === "/dashboard";
  const nav = useSlidingThumb<HTMLElement>('[aria-current="page"]', pathname);
  // condense the bar once the page scrolls, so content gets the room back
  const [condensed, setCondensed] = useState(false);
  useEffect(() => {
    const on = () => setCondensed(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header
      className="app-header sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur-md transition-shadow duration-300"
      data-condensed={condensed ? "1" : "0"}
    >
      {/* thin lime rule echoes the logo's outer ring */}
      <div className="h-[3px] bg-brand-lime" aria-hidden="true" />
      <div
        className={`bar mx-auto flex max-w-6xl items-center gap-3 px-4 sm:gap-6 sm:px-6 ${condensed ? "h-[58px]" : "h-[64px] sm:h-[72px]"}`}
      >
        <Link href="/dashboard" className="group flex shrink-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={LOGO}
            alt="Open Eyes Technologies"
            width={52}
            height={52}
            className={`logo transition-transform duration-500 group-hover:rotate-[-8deg] ${
              condensed ? "h-10 w-10" : "h-11 w-11 sm:h-[52px] sm:w-[52px]"
            }`}
            data-testid="brand-logo"
          />
          <span className="hidden leading-tight sm:block">
            <span className="block text-[15px] font-semibold tracking-tight text-heading">Voice-to-Visual Agent</span>
            <span className="block text-xs text-muted">Open Eyes Technologies</span>
          </span>
        </Link>
        <nav className="relative flex gap-1" aria-label="Main" ref={nav.ref}>
          <span className="slider-thumb bg-accent-soft" style={nav.style} aria-hidden="true" />
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(n.href + "/");
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`relative z-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-300 ${
                  active ? "text-heading" : "text-muted hover:bg-subtle hover:text-heading"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        {/* The only Start button lives on the Capture page; elsewhere we just show the live session. */}
        {agent.running && !onDashboard ? (
          <Link
            href="/dashboard"
            className="fade-up ml-auto rounded-md px-2 py-1 transition-colors hover:bg-subtle"
            data-testid="header-session"
          >
            <AgentStatus state={agent.agentState} />
          </Link>
        ) : null}
      </div>
    </header>
  );
}
