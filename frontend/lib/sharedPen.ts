interface ProbeTab {
  code: number;
  color: [number, number, number];
}

export function requestPen<T>(request: { action: string; id?: string; [key: string]: unknown }, timeout = 3000): Promise<T | null> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    function finish(result: T | null) {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    }
    function onMessage(e: MessageEvent) {
      const msg = e.data;
      if (e.source === window && msg?.source === "vva-extension" && msg.type === "pen-response" && msg.requestId === requestId) {
        finish(msg.result as T);
      }
    }
    const timer = setTimeout(() => finish(null), timeout);
    window.addEventListener("message", onMessage);
    window.postMessage({ source: "vva-page", type: "pen-request", requestId, request: { ...request, expiresAt: Date.now() + timeout } }, location.origin);
  });
}

function probeReader(video: HTMLVideoElement, candidates: ProbeTab[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return () => {
    if (!ctx || !video.videoWidth || video.readyState < 2) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    // A tab may be zoomed or the stream scaled. Find the three swatches across possible widths.
    for (let cell = 3; cell <= 80; cell++) {
      const y = Math.floor(cell / 2);
      const matches = (point: number, rgb: number[]) => {
        const i = (y * canvas.width + Math.floor(point * cell)) * 4;
        return rgb.every((value, channel) => Math.abs(data[i + channel] - value) < 21);
      };
      if (!matches(0.5, [255, 0, 255]) || !matches(2.5, [0, 255, 255])) continue;
      const target = candidates.find(({ color }) => matches(1.5, color));
      if (target) return target;
    }
    return null;
  };
}

export async function identifySharedTab(video: HTMLVideoElement, verifyId?: string): Promise<string | null> {
  const id = crypto.randomUUID();
  const candidates = await requestPen<ProbeTab[]>({ action: "probe", id, verifyId });
  if (!candidates?.length) {
    await requestPen({ action: "identify", id });
    return null;
  }
  const read = probeReader(video, candidates);
  let target = read();
  const deadline = performance.now() + 1500;
  while (!target && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 70));
    target = read();
  }
  const found = await requestPen<boolean>({ action: "identify", id, code: target?.code });
  // Wait for the captured video to show the tab after its temporary marker is removed.
  const cleanDeadline = performance.now() + 3000;
  while (read() && performance.now() < cleanDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 70));
  }
  if (read()) throw new Error("The shared tab hasn’t refreshed for the screenshot yet");
  return found && target ? id : null;
}
