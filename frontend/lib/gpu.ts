/**
 * Shared rules for the Three.js layer: when to animate, how hard to push the GPU, and when to stop.
 * Every 3D surface degrades the same way: no WebGL → CSS fallback; reduced motion → one still frame;
 * low-power device → lower resolution and 30fps; hidden tab or off-screen → no frames at all.
 */

export type Tier = "high" | "low";

export function webglAvailable(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function gpuTier(): Tier {
  if (typeof navigator === "undefined") return "low";
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const cores = nav.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 8;
  const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  if (nav.connection?.saveData || cores <= 4 || mem <= 4 || (coarse && cores <= 6)) return "low";
  return "high";
}

export function reducedMotionQuery(): MediaQueryList | null {
  return typeof window === "undefined" ? null : window.matchMedia("(prefers-reduced-motion: reduce)");
}

export function darkQuery(): MediaQueryList | null {
  return typeof window === "undefined" ? null : window.matchMedia("(prefers-color-scheme: dark)");
}

/**
 * A requestAnimationFrame loop that pauses while the tab is hidden, caps the frame rate on low tiers,
 * and backs off to a lower resolution if frames keep running slow. Returns a stop function.
 */
export function startLoop(
  frame: (timeSec: number, dtSec: number) => void,
  opts: { fps?: number; onSlow?: () => void } = {},
): () => void {
  const minDt = opts.fps ? 1 / opts.fps - 0.002 : 0;
  let raf = 0;
  let last = performance.now();
  let acc = 0;
  let slowFrames = 0;
  let warned = false;
  let running = true;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    acc += dt;
    last = now;
    if (acc < minDt) return;
    // sustained frames slower than ~40fps → ask the caller to lighten the load, once
    if (!warned && opts.onSlow) {
      slowFrames = acc > 1 / 40 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames > 45) {
        warned = true;
        opts.onSlow();
      }
    }
    frame(now / 1000, acc);
    acc = 0;
  };
  const onVis = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
    } else if (running) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };
  document.addEventListener("visibilitychange", onVis);
  raf = requestAnimationFrame(tick);
  return () => {
    running = false;
    cancelAnimationFrame(raf);
    document.removeEventListener("visibilitychange", onVis);
  };
}
