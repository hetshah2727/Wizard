"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicStatus = "idle" | "requesting" | "active" | "denied" | "error";

function describeMicError(err: unknown): { status: MicStatus; message: string } {
  const name = (err as DOMException)?.name;
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return {
        status: "denied",
        message: "Microphone permission was denied. Allow microphone access in the browser's site settings.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
      return { status: "error", message: "No microphone was found. Connect a microphone and try again." };
    case "NotReadableError":
      return { status: "error", message: "The microphone is in use by another application or could not be opened." };
    default:
      return { status: "error", message: `Could not start the microphone: ${(err as Error)?.message ?? err}` };
  }
}

/**
 * Captures the microphone through an AudioWorklet and emits 80 ms frames of
 * 16 kHz mono PCM16 via `onFrame`. Also exposes a smoothed input level.
 */
export function useMicrophone(onFrame: (buf: ArrayBuffer) => void) {
  const [status, setStatus] = useState<MicStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [deviceLabel, setDeviceLabel] = useState("");
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const wantedRef = useRef(false); // user wants the mic on (auto-recover if the device drops)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);
  const startRef = useRef<() => Promise<boolean>>(async () => false);

  const release = useCallback(() => {
    nodeRef.current?.port.close();
    nodeRef.current?.disconnect();
    nodeRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    setLevel(0);
  }, []);

  const stop = useCallback(() => {
    wantedRef.current = false;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    release();
    setStatus((s) => (s === "active" || s === "requesting" || s === "error" ? "idle" : s));
  }, [release]);

  /** Microphone vanished (Bluetooth headset dropped, device switched): reconnect automatically. */
  const scheduleRecover = useCallback(() => {
    if (!wantedRef.current) return;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    const delay = Math.min(8000, 1000 * 2 ** Math.min(retries.current, 3));
    retries.current += 1;
    setStatus("error");
    setError(`Microphone disconnected — reconnecting (attempt ${retries.current})…`);
    retryTimer.current = setTimeout(() => void startRef.current(), delay);
  }, []);

  const start = useCallback(async (): Promise<boolean> => {
    wantedRef.current = true;
    if (streamRef.current) return true;
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
      setStatus("error");
      setError("This browser does not support microphone capture with AudioWorklet (use a recent Chrome, Edge or Firefox over http://localhost or HTTPS).");
      return false;
    }
    setStatus("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      // Prefer a 16 kHz context: Chrome/Edge then resample the mic with a proper
      // high-quality filter (better transcription). Firefox rejects mixed sample
      // rates, so fall back to the device rate + the worklet's resampler.
      let ctx = new AudioContext({ sampleRate: 16000 });
      let source: MediaStreamAudioSourceNode;
      try {
        source = ctx.createMediaStreamSource(stream);
      } catch {
        await ctx.close();
        ctx = new AudioContext();
        source = ctx.createMediaStreamSource(stream);
      }
      await ctx.audioWorklet.addModule(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/worklets/pcm-recorder.worklet.js`);
      const node = new AudioWorkletNode(ctx, "pcm-recorder", { numberOfInputs: 1, numberOfOutputs: 0 });
      node.port.onmessage = (e: MessageEvent) => {
        const d = e.data as { type: string; buffer?: ArrayBuffer; rms?: number };
        if (d.type === "pcm" && d.buffer) onFrameRef.current(d.buffer);
        else if (d.type === "level" && typeof d.rms === "number") {
          const v = Math.min(1, Math.sqrt(d.rms) * 2.2);
          setLevel((prev) => prev * 0.5 + v * 0.5);
        }
      };
      source.connect(node);
      if (ctx.state === "suspended") await ctx.resume();
      const track = stream.getAudioTracks()[0];
      track.onended = () => {
        release();
        scheduleRecover();
      };
      setDeviceLabel(track.label);
      ctxRef.current = ctx;
      streamRef.current = stream;
      nodeRef.current = node;
      retries.current = 0;
      setError(null);
      setStatus("active");
      return true;
    } catch (err) {
      const d = describeMicError(err);
      release();
      if (d.status === "denied") {
        wantedRef.current = false;
        setStatus(d.status);
        setError(d.message);
      } else if (retries.current > 0 && retries.current < 8) {
        scheduleRecover(); // device still unavailable — keep trying for a while
      } else {
        setStatus(d.status);
        setError(d.message);
      }
      return false;
    }
  }, [release, scheduleRecover]);
  startRef.current = start;

  // A headset reconnecting / a new mic appearing: recover immediately.
  useEffect(() => {
    const onChange = () => {
      if (wantedRef.current && !streamRef.current) {
        if (retryTimer.current) clearTimeout(retryTimer.current);
        void startRef.current();
      }
    };
    navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
  }, []);

  useEffect(() => stop, [stop]);

  return { status, error, level, deviceLabel, start, stop };
}
