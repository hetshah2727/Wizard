"use client";

import { useCallback, useEffect, useState } from "react";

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
