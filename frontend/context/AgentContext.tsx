"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useVoiceAgent, type VoiceAgent } from "@/hooks/useVoiceAgent";

const AgentContext = createContext<VoiceAgent | null>(null);

/** Keeps the agent (mic, tab share, socket) alive while navigating between pages. */
export function AgentProvider({ children }: { children: ReactNode }) {
  const agent = useVoiceAgent();
  return <AgentContext.Provider value={agent}>{children}</AgentContext.Provider>;
}

export function useAgent(): VoiceAgent {
  const ctx = useContext(AgentContext);
  if (!ctx) throw new Error("useAgent must be used inside <AgentProvider>");
  return ctx;
}
