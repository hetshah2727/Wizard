"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicConfig } from "@/lib/types";

export interface WakeDetection {
  engine: string;
  phrase: string;
  score: number;
  at: number;
}

const STORAGE_KEY = "vva.wakeEnabled";

/**
 * Wake-word UI state. Detection itself runs locally in the Python backend
 * (openWakeWord + Whisper keyword spotting); this hook tracks the user's
 * preference, the phrases that are active and recent detections.
 */
export function useWakeWord(config: PublicConfig | null) {
  const [enabled, setEnabledState] = useState(true);
  const [lastDetection, setLastDetection] = useState<WakeDetection | null>(null);
  const [justDetected, setJustDetected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      if (v !== null) setEnabledState(v === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setEnabled = useCallback((v: boolean) => {
    setEnabledState(v);
    try {
      localStorage.setItem(STORAGE_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  const onDetected = useCallback((d: Omit<WakeDetection, "at">) => {
    setLastDetection({ ...d, at: Date.now() });
    setJustDetected(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setJustDetected(false), 2500);
  }, []);

  const phrases = useMemo(() => {
    if (!config) return [] as string[];
    const out: string[] = [];
    if (config.wake_engines.includes("transcript")) out.push(config.wake_phrase);
    if (config.wake_engines.includes("openwakeword"))
      out.push(...config.wake_models.filter((m) => !/[\\/]/.test(m)).map((m) => m.replace(/_/g, " ")));
    return out.map((p) => p.replace(/\b\w/g, (c) => c.toUpperCase()));
  }, [config]);

  return { enabled, setEnabled, lastDetection, justDetected, onDetected, phrases };
}
