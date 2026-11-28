"use client";

import { useEffect } from "react";
import { useAgent } from "@/context/AgentContext";

/**
 * Flags the agent's own browser tab title while a session is live.
 * (The agent ball over the shared tab is the floating Picture-in-Picture window, see FloatingWizard.)
 */
export default function FloatingIndicator() {
  const a = useAgent();
  useEffect(() => {
    const base = "Wizard";
    if (!a.running) document.title = base;
    else if (a.agentState === "RECORDING") document.title = `● Recording · ${base}`;
    else document.title = `Listening · ${base}`;
  }, [a.running, a.agentState]);
  return null;
}
