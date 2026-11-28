"use client";

import { useCallback, useEffect, useState } from "react";
import { BACKEND_URL } from "@/services/api";

export interface OverlayInfo {
  connected: number;
  versions: string[];
  expected_version: string;
  outdated: boolean;
  /** versions of connected copies older than expected_version (one per browser that needs updating) */
  outdated_versions?: string[];
}

/** Is the Wizard pen (browser extension) connected, and is it the current version? */
export function useOverlayStatus(pollMs = 4000) {
  const [info, setInfo] = useState<OverlayInfo | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`${BACKEND_URL}/api/overlay`)
        .then((r) => r.json())
        .then((d) => alive && setInfo(d))
        .catch(() => alive && setInfo(null));
    load();
    const t = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pollMs]);
  return info;
}

export interface LocalExtension {
  /** "checking" until we've waited long enough to say it's absent */
  state: "checking" | "missing" | "present";
  version: string | null;
  /** the extension's background is connected to Wizard (i.e. it's actually working) */
  connected: boolean;
}

/**
 * The extension installed in THIS browser. Its content script answers on the Wizard page via
 * window.postMessage (it never docks here). Server-side counts can't be used for this: they include
 * every browser connected to Wizard, not just this one.
 */
export function useLocalExtension(): LocalExtension {
  const [ext, setExt] = useState<LocalExtension>({ state: "checking", version: null, connected: false });
  useEffect(() => {
    let lastSeen = 0;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || !e.data || e.data.source !== "vva-extension") return;
      lastSeen = Date.now();
      setExt({ state: "present", version: String(e.data.version), connected: !!e.data.connected });
    };
    window.addEventListener("message", onMsg);
    window.postMessage({ source: "vva-page", type: "ping" }, window.location.origin);
    // No answer within 2.5s → not installed; no answer for 10s → removed or disabled since.
    const first = setTimeout(() => !lastSeen && setExt({ state: "missing", version: null, connected: false }), 2500);
    const watch = setInterval(() => {
      if (lastSeen && Date.now() - lastSeen > 10_000) {
        lastSeen = 0;
        setExt({ state: "missing", version: null, connected: false });
      }
    }, 2000);
    return () => {
      window.removeEventListener("message", onMsg);
      clearTimeout(first);
      clearInterval(watch);
    };
  }, []);
  return ext;
}

/** Simple dotted-version comparison: is `a` older than `b`? */
export function versionLess(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0;
  }
  return false;
}

export type MicPermission ="granted" | "denied" | "prompt" | "unknown";

/** Microphone permission state, plus a way to ask for it outside of a session. */
export function useMicPermission() {
  const [state, setState] = useState<MicPermission>("unknown");

  useEffect(() => {
    let status: PermissionStatus | null = null;
    const sync = () => status && setState(status.state as MicPermission);
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s;
        sync();
        s.addEventListener("change", sync);
      })
      .catch(() => setState("unknown"));
    return () => status?.removeEventListener("change", sync);
  }, []);

  const request = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setState("granted");
      return true;
    } catch {
      setState("denied");
      return false;
    }
  }, []);

  return { state, request };
}

/** Microphone and screen sharing only exist on HTTPS (or localhost). */
export function useSecureContext() {
  const [secure, setSecure] = useState(true);
  useEffect(() => setSecure(window.isSecureContext), []);
  return secure;
}

/** Where the HTTPS copy of this page lives (set at build time), if this one is insecure. */
export function secureUrl(): string | null {
  const base = process.env.NEXT_PUBLIC_SECURE_ORIGIN;
  if (!base || typeof window === "undefined") return null;
  return base.replace(/\/$/, "") + window.location.pathname + window.location.search;
}

/** The Wizard pen version that draws marks on the shared tab itself. */
export const PEN_VERSION = "2.1.0";

/**
 * True when this browser's Wizard pen (2.0+) is connected and draws the pencil marks on the shared
 * tab as well (the app and the floating ball always draw them too).
 */
export function usePenOnTab(): boolean {
  const ext = useLocalExtension();
  return ext.state === "present" && ext.connected && !!ext.version && !versionLess(ext.version, PEN_VERSION);
}
