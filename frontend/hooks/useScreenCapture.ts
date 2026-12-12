"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { identifySharedTab } from "@/lib/sharedPen";

export type ShareStatus = "idle" | "requesting" | "sharing" | "denied" | "unsupported" | "error";

export interface CapturedFrame {
  blob: Blob;
  width: number;
  height: number;
  capturedAt: number;
  penCaptureId: string | null;
}

interface ImageCaptureLike {
  grabFrame(): Promise<ImageBitmap>;
}
declare global {
  interface Window {
    ImageCapture?: new (track: MediaStreamTrack) => ImageCaptureLike;
  }
}

/**
 * Browser-tab screen sharing via getDisplayMedia(). Frames are grabbed at the
 * stream's native resolution only when a capture is requested.
 */
export function useScreenCapture(onEnded?: () => void) {
  const [status, setStatus] = useState<ShareStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [surface, setSurface] = useState<{ label: string; type: string; width: number; height: number } | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  // Determined after mount so server and client render the same markup (no hydration mismatch).
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    setSupported(!!navigator.mediaDevices?.getDisplayMedia);
  }, []);

  const cleanup = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStream(null);
    setSurface(null);
  }, []);

  const stop = useCallback(() => {
    cleanup();
    setStatus("idle");
  }, [cleanup]);

  /** Must be called from a user gesture (click). */
  const start = useCallback(async (): Promise<boolean> => {
    if (streamRef.current) return true;
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStatus("unsupported");
      setError("Screen sharing is not supported in this browser. Use a recent desktop Chrome, Edge or Firefox.");
      return false;
    }
    setStatus("requesting");
    try {
      const options: DisplayMediaStreamOptions & Record<string, unknown> = {
        video: {
          displaySurface: "browser",
          width: { ideal: 3840 },
          height: { ideal: 2160 },
          frameRate: { ideal: 5, max: 15 },
          cursor: "always",
        } as MediaTrackConstraints,
        audio: false,
        preferCurrentTab: false,
        selfBrowserSurface: "include",
        surfaceSwitching: "include",
        monitorTypeSurfaces: "exclude",
      };
      const s = await navigator.mediaDevices.getDisplayMedia(options);
      const track = s.getVideoTracks()[0];
      const settings = track.getSettings() as MediaTrackSettings & { displaySurface?: string };
      track.onended = () => {
        // user clicked "Stop sharing" in the browser UI
        cleanup();
        setStatus("idle");
        setError("Screen sharing was stopped.");
        onEndedRef.current?.();
      };
      const video = videoRef.current ?? document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = s;
      await video.play().catch(() => undefined);
      videoRef.current = video;
      streamRef.current = s;
      setStream(s);
      setSurface({
        label: track.label,
        type: settings.displaySurface ?? "unknown",
        width: settings.width ?? 0,
        height: settings.height ?? 0,
      });
      setStatus("sharing");
      if (settings.displaySurface && settings.displaySurface !== "browser") {
        setError("Tip: you shared a window/screen. Sharing a browser tab gives the cleanest screenshots.");
      }
      return true;
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === "NotAllowedError") {
        setStatus("denied");
        setError("Screen sharing was cancelled or blocked. Click “Share tab” to try again.");
      } else if (name === "InvalidStateError") {
        setStatus("idle");
        setError("The browser requires a direct click to start sharing — click “Share tab”.");
      } else {
        setStatus("error");
        setError(`Could not start screen sharing: ${(err as Error)?.message ?? err}`);
      }
      return false;
    }
  }, [cleanup]);

  const captureFrame = useCallback(async (usePen = false): Promise<CapturedFrame> => {
    const s = streamRef.current;
    const track = s?.getVideoTracks()[0];
    if (!s || !track || track.readyState !== "live") throw new Error("Screen sharing is not active");

    const video = videoRef.current;
    const canIdentify = usePen && video && track.getSettings().displaySurface === "browser";
    const penCaptureId = canIdentify ? await identifySharedTab(video) : null;
    if (streamRef.current !== s || track.readyState !== "live") throw new Error("Screen sharing stopped during capture");
    let bitmap: ImageBitmap | null = null;
    if (!canIdentify && window.ImageCapture) {
      try {
        bitmap = await new window.ImageCapture(track).grabFrame();
      } catch {
        bitmap = null;
      }
    }
    const width = bitmap?.width ?? video?.videoWidth ?? 0;
    const height = bitmap?.height ?? video?.videoHeight ?? 0;
    if (!width || !height) throw new Error("No video frame available yet");

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
    } else if (video) {
      ctx.drawImage(video, 0, 0, width, height);
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed"))), "image/png"),
    );
    return { blob, width, height, capturedAt: Date.now(), penCaptureId };
  }, []);

  const confirmPenCapture = useCallback(async (captureId: string): Promise<boolean> => {
    const stream = streamRef.current;
    const video = videoRef.current;
    if (!stream || !video) return false;
    const verified = await identifySharedTab(video, captureId).catch(() => null);
    return !!verified && streamRef.current === stream;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  return { status, error, surface, stream, supported, start, stop, captureFrame, confirmPenCapture, isSharing: status === "sharing" };
}
