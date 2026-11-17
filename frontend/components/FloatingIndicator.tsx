"use client";

import { useEffect } from "react";
import { useAgent } from "@/context/AgentContext";

/**
 * Flags the agent's own browser tab title while a session is live.
 * (The on-page agent over the captured site is provided by the browser extension in /extension.)
 */
export default function FloatingIndicator() {
  const a = useAgent();
  useEffect(() => {
    const base = "Voice-to-Visual Agent";
    if (!a.running) document.title = base;
    else if (a.agentState === "RECORDING") document.title = `● Recording · ${base}`;
    else document.title = `Listening · ${base}`;
  }, [a.running, a.agentState]);
  return null;
}
