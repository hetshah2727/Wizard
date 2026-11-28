"use client";

import { useState } from "react";
import { useLocalExtension, useOverlayStatus, versionLess } from "@/hooks/useEnvironment";
import { Alert, Download, X } from "./icons";
import { Reveal } from "./motion";

const EXTENSION_ZIP = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/jarvis-extension.zip`;

/**
 * Shown whenever ANY connected browser runs an old on-page assistant — including a browser other
 * than this one, which the setup checklist can't see. An old copy silently misses newer features
 * (pencil marks on the tab, saved badges), so it's worth a loud, dismissible prompt.
 */
export default function ExtensionUpdateBanner() {
  const overlay = useOverlayStatus(10000);
  const local = useLocalExtension();
  const [hidden, setHidden] = useState<string | null>(null);
  const [howTo, setHowTo] = useState(false);

  const expected = overlay?.expected_version;
  const old = overlay?.outdated_versions ?? [];
  const thisOne = local.state === "present" && !!local.version && !!expected && versionLess(local.version, expected);
  const key = old.join(",");
  if (!expected || !old.length || hidden === key) return null;

  const where = thisOne
    ? `This browser has v${local.version}`
    : old.length === 1
      ? `A browser connected to Jarvis has v${old[0]}`
      : `Browsers connected to Jarvis have v${old.join(", v")}`;

  return (
    <div role="status" className="fade-up relative rounded-2xl border border-warn/25 bg-warn-soft px-4 py-3 text-sm text-fg backdrop-blur-xl" data-testid="extension-update">
      <div className="flex flex-wrap items-center gap-3 pr-8 sm:pr-0">
        <Alert className="shrink-0 text-warn" />
        <p className="min-w-0 flex-1 basis-60">
          <b className="font-semibold">Update the Jarvis Chrome extension.</b> {where} — v{expected} is current.
          Until then, marks won’t appear on that browser’s shared tab.
        </p>
        <a className="btn-secondary btn-sm" href={EXTENSION_ZIP} download>
          <Download size={14} /> Download v{expected}
        </a>
        <button className="btn-ghost btn-sm" aria-expanded={howTo} onClick={() => setHowTo((v) => !v)}>
          How to update
        </button>
        <button
          className="btn-ghost btn-sm absolute top-2 right-2 sm:static"
          aria-label="Dismiss"
          onClick={() => setHidden(key)}
        >
          <X size={14} />
        </button>
      </div>
      <Reveal open={howTo}>
        <ol className="mt-3 list-decimal space-y-1 pl-9 text-[13px] text-muted">
          <li>Unzip the download, replacing the files in the folder you installed from.</li>
          <li>
            Open <code className="text-fg">chrome://extensions</code> and click the reload icon on Jarvis (or remove it and use{" "}
            <b className="text-fg">Load unpacked</b>).
          </li>
          <li>Refresh the tab you share. Do this in every browser you use with Jarvis.</li>
        </ol>
      </Reveal>
    </div>
  );
}
