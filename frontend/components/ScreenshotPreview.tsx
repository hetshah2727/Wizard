"use client";

import { useAgent } from "@/context/AgentContext";

/** Last frame captured from the shared tab (kept in the browser as an object URL). */
export default function ScreenshotPreview() {
  const { lastShot } = useAgent();
  return (
    <section className="card p-5">
      <h2 className="text-base font-semibold text-slate-900">Last captured screenshot</h2>
      {lastShot ? (
        <>
          <a href={lastShot.url} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-lg border border-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={lastShot.url} alt="Last captured screenshot" className="w-full" />
          </a>
          <p className="mt-2 text-xs text-slate-500">
            {lastShot.width}×{lastShot.height}px · {new Date(lastShot.at).toLocaleTimeString()}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-500">Nothing captured yet.</p>
      )}
    </section>
  );
}
