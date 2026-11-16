"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assetUrl } from "@/services/api";

const STORAGE_KEY = "vva.voiceReplies";

interface Utterance {
  text: string;
  audioUrl: string | null;
}

/**
 * Plays the agent's spoken replies one after another: Groq TTS audio when the
 * backend provides it, otherwise the browser's built-in speech synthesis.
 * `onPlayingChange(true/false)` fires when the queue starts / fully drains, so the
 * backend can mute the mic meanwhile and start listening for an answer afterwards.
 */
export function useAgentVoice(onPlayingChange: (playing: boolean) => void) {
  const [enabled, setEnabledState] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const queue = useRef<Utterance[]>([]);
  const busy = useRef(false);
  const enabledRef = useRef(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const cb = useRef(onPlayingChange);
  cb.current = onPlayingChange;

  useEffect(() => {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      if (v !== null) {
        enabledRef.current = v === "1";
        setEnabledState(v === "1");
      }
    } catch {
      /* ignore */
    }
  }, []);

  const setEnabled = useCallback((v: boolean) => {
    enabledRef.current = v;
    setEnabledState(v);
    try {
      localStorage.setItem(STORAGE_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (!v) {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    }
  }, []);

  const speakBrowser = (text: string) =>
    new Promise<void>((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices();
      u.voice =
        voices.find((v) => /en-(US|GB|IN)/i.test(v.lang) && /natural|neural|google|aria|jenny/i.test(v.name)) ??
        voices.find((v) => v.lang.startsWith("en")) ??
        null;
      u.rate = 1.05;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      synth.speak(u);
      setTimeout(resolve, 15000); // safety
    });

  const playUrl = (url: string) =>
    new Promise<boolean>((resolve) => {
      const a = audioRef.current ?? new Audio();
      audioRef.current = a;
      a.src = assetUrl(url);
      a.onended = () => resolve(true);
      a.onerror = () => resolve(false);
      a.play().catch(() => resolve(false));
      setTimeout(() => resolve(true), 20000);
    });

  const drain = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSpeaking(true);
    cb.current(true);
    while (queue.current.length) {
      const item = queue.current.shift()!;
      if (!enabledRef.current) continue;
      const ok = item.audioUrl ? await playUrl(item.audioUrl) : false;
      if (!ok) await speakBrowser(item.text);
      await new Promise((r) => setTimeout(r, 150)); // let room echo die down
    }
    busy.current = false;
    setSpeaking(false);
    cb.current(false);
  }, []);

  const say = useCallback(
    (text: string, audioUrl: string | null) => {
      queue.current.push({ text, audioUrl });
      void drain();
    },
    [drain],
  );

  /** Short two-tone chime when the wake word is heard (instant, no network). */
  const chime = useCallback(() => {
    if (!enabledRef.current) return;
    try {
      const ctx = ctxRef.current ?? new AudioContext();
      ctxRef.current = ctx;
      const now = ctx.currentTime;
      [880, 1320].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now + i * 0.11);
        g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.11 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.18);
        o.connect(g).connect(ctx.destination);
        o.start(now + i * 0.11);
        o.stop(now + i * 0.11 + 0.2);
      });
    } catch {
      /* audio unavailable */
    }
  }, []);

  const stop = useCallback(() => {
    queue.current = [];
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
  }, []);

  return { enabled, setEnabled, speaking, say, chime, stop };
}
