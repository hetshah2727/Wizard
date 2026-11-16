"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAgent } from "@/context/AgentContext";
import AgentStatus from "./AgentStatus";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/reports", label: "Report history" },
];

export default function AppHeader() {
  const pathname = usePathname();
  const agent = useAgent();
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z" />
              <path d="M19 11a7 7 0 0 1-14 0M12 18v3" />
            </svg>
          </span>
          Voice-to-Visual Agent
        </Link>
        <nav className="flex gap-1">
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(n.href + "/");
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  active ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {agent.running ? <AgentStatus state={agent.agentState} compact /> : null}
          {agent.running ? (
            <button className="btn-secondary py-1.5!" onClick={agent.stop}>
              Stop agent
            </button>
          ) : (
            <button className="btn-primary py-1.5!" onClick={() => void agent.start()}>
              Start agent
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
