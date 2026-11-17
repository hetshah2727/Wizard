"use client";

import { useEffect, useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { useLocalExtension, useMicPermission, useOverlayStatus, useSecureContext, versionLess } from "@/hooks/useEnvironment";
import { Check, ChevronDown, Download, Eye, Mic, Monitor, Puzzle } from "./icons";

const HIDE_KEY = "vva.setupHidden";
const EXTENSION_ZIP = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/jarvis-extension.zip`;

interface Step {
  id: string;
  icon: React.ReactNode;
  title: string;
  body: React.ReactNode;
  done: boolean;
  action?: React.ReactNode;
}

/** First-run "Get ready" list. Collapses to one line once everything is in place. */
export default function SetupChecklist() {
  const a = useAgent();
  const mic = useMicPermission();
  const overlay = useOverlayStatus(15000); // only for the expected version
  const ext = useLocalExtension();
  const secure = useSecureContext();
  const [open, setOpen] = useState(true);
  const [howTo, setHowTo] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(HIDE_KEY) === "1") setOpen(false);
    } catch {
      /* ignore */
    }
  }, []);

  const micDone = mic.state === "granted" || a.mic.status === "active";
  // Done only when THIS browser's extension is installed, current, and connected to Jarvis.
  const expected = overlay?.expected_version ?? null;
  const extOutdated = ext.state === "present" && !!ext.version && !!expected && versionLess(ext.version, expected);
  const extOffline = ext.state === "present" && !extOutdated && !ext.connected;
  const extDone = ext.state === "present" && !extOutdated && ext.connected;
  const consentDone = a.cloudConsent;
  const shareDone = a.screen.isSharing;

  const steps: Step[] = [
    {
      id: "mic",
      icon: <Mic />,
      title: "Allow the microphone",
      body:
        mic.state === "denied"
          ? "Blocked. Click the lock icon in the address bar, set Microphone to Allow, then reload."
          : "So Jarvis can hear “Hey Visual” and your instructions.",
      done: micDone,
      action:
        mic.state !== "denied" && secure ? (
          <button className="btn-secondary btn-sm" onClick={() => void mic.request()}>
            Allow
          </button>
        ) : null,
    },
    {
      id: "extension",
      icon: <Puzzle />,
      title:
        ext.state === "checking"
          ? "Looking for the on-page assistant…"
          : extOutdated
            ? "Update the on-page assistant"
            : extOffline
              ? "On-page assistant can’t reach Jarvis"
              : "Add the on-page assistant",
      body: extOutdated ? (
        <>
          This browser has v{ext.version}; v{expected} is current. Download it, replace the old folder’s files, then click
          reload in chrome://extensions.
        </>
      ) : extOffline ? (
        <>Installed (v{ext.version}) but not connected. Click the extension’s icon and check the Jarvis address.</>
      ) : ext.state === "checking" ? (
        "Checking this browser…"
      ) : (
        "A small Chrome extension that shows the agent on the tab you’re testing."
      ),
      done: extDone,
      action:
        ext.state === "checking" || extOffline ? null : (
          <div className="flex gap-2">
            <a className="btn-secondary btn-sm" href={EXTENSION_ZIP} download>
              <Download size={14} /> Download
            </a>
            <button className="btn-ghost btn-sm" aria-expanded={howTo} onClick={() => setHowTo((v) => !v)}>
              How to install
            </button>
          </div>
        ),
    },
    {
      id: "consent",
      icon: <Eye />,
      title: "Let Gemini see screenshots",
      body: "Needed to find the element you describe. Only screenshots you capture are sent to Google — never audio.",
      done: consentDone,
      action: (
        <button className="btn-secondary btn-sm" onClick={() => a.setCloudConsent(true)}>
          Allow
        </button>
      ),
    },
    {
      id: "share",
      icon: <Monitor />,
      title: "Share the tab you’re testing",
      body: "Start session asks for this automatically, or do it now.",
      done: shareDone,
      action: secure ? (
        <button className="btn-secondary btn-sm" onClick={() => void a.shareScreen()} disabled={!a.screen.supported}>
          Share tab
        </button>
      ) : null,
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  const allDone = doneCount === steps.length;

  const toggle = () => {
    setOpen((v) => {
      try {
        localStorage.setItem(HIDE_KEY, v ? "1" : "0");
      } catch {
        /* ignore */
      }
      return !v;
    });
  };

  if (allDone && !open) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted" data-testid="setup-ready">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-success-soft text-success">
          <Check size={12} />
        </span>
        Ready — say “Hey Visual”.
      </div>
    );
  }

  return (
    <section className="card" aria-labelledby="setup-title" data-testid="setup-checklist">
      <button
        className="flex w-full items-center gap-3 px-5 py-4 text-left"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="setup-steps"
      >
        <div className="flex-1">
          <h2 id="setup-title" className="text-[15px] font-semibold text-heading">
            {allDone ? "You’re all set" : "Get ready"}
          </h2>
          <p className="text-[13px] text-muted">
            {allDone ? "Say “Hey Visual” to file your first bug." : `${doneCount} of ${steps.length} done`}
          </p>
        </div>
        <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-subtle sm:block" aria-hidden="true">
          <div className="h-full rounded-full bg-success-solid transition-[width] duration-500" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <ChevronDown className={`text-faint transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <ol id="setup-steps" className="border-t border-line">
          {steps.map((s) => (
            <li key={s.id} className="border-b border-line last:border-b-0" data-testid={`step-${s.id}`} data-done={s.done}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                    s.done ? "bg-success-soft text-success" : "bg-subtle text-muted"
                  }`}
                >
                  {s.done ? <Check size={15} /> : s.icon}
                </span>
                <div className="min-w-0 flex-1 basis-56">
                  <p className={`text-sm font-medium ${s.done ? "text-muted line-through decoration-line-strong" : "text-fg"}`}>
                    {s.title}
                  </p>
                  {!s.done ? <p className="text-[13px] text-muted">{s.body}</p> : null}
                </div>
                {!s.done ? s.action : <span className="text-[13px] text-success">Done</span>}
              </div>
              {s.id === "extension" && howTo && !s.done ? (
                <ol className="mx-5 mb-4 ml-17 list-decimal space-y-1 rounded-lg bg-subtle py-3 pr-4 pl-8 text-[13px] text-muted" data-testid="install-steps">
                  <li>Unzip the download into a folder you’ll keep.</li>
                  <li>
                    Open <code className="text-fg">chrome://extensions</code> and switch on <b className="text-fg">Developer mode</b>.
                  </li>
                  <li>
                    Click <b className="text-fg">Load unpacked</b> and pick the unzipped folder. (Updating? Click the reload icon instead.)
                  </li>
                </ol>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
