"use client";

import { secureUrl, useSecureContext } from "@/hooks/useEnvironment";
import { Lock } from "./icons";

/** Shown when the app is opened on plain http, where browsers switch off the mic and screen sharing. */
export default function InsecureBanner() {
  const secure = useSecureContext();
  if (secure) return null;
  const href = secureUrl();
  return (
    <div role="alert" className="fade-up border-b border-line bg-warn-soft">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm text-fg sm:px-6">
        <Lock className="shrink-0 text-warn" />
        <span className="flex-1">
          The microphone and screen sharing only work on the secure version of this page.
        </span>
        {href ? (
          <a className="btn-primary btn-sm" href={href}>
            Open secure version
          </a>
        ) : null}
      </div>
    </div>
  );
}
