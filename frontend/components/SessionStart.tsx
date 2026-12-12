"use client";

import { useState } from "react";
import { useAgent } from "@/context/AgentContext";
import { PEN_VERSION, secureUrl, useLocalExtension, useMicPermission, useSecureContext, versionLess } from "@/hooks/useEnvironment";
import { useFloating } from "./FloatingWizard";
import GlassOrb from "./GlassOrb";
import SettingsPopover from "./SettingsPopover";
import { Alert, Check, Download, Play } from "./icons";
import { Reveal } from "./motion";

const PEN_ZIP = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/wizard-pen.zip`;
const CONSENT_ASKED_KEY = "vva.consentAsked";

function consentAsked(): boolean {
  try {
    return localStorage.getItem(CONSENT_ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

function StepNumber({ n, done }: { n: number; done?: boolean }) {
  return (
    <span
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold transition-colors duration-500 ${
        done ? "pop bg-success-solid text-white shadow-[0_6px_14px_-6px_rgb(34_179_94/0.8)]" : "mark-drop text-white [text-shadow:0_1px_2px_rgb(40_30_120/0.55)]"
      }`}
      aria-hidden="true"
    >
      {done ? <Check size={15} /> : n}
    </span>
  );
}

/** The Gemini question, asked once, in place, as part of starting — not as a separate setup step. */
function ConsentPrompt({ onChoose, onCancel }: { onChoose: (allow: boolean) => void; onCancel: () => void }) {
  return (
    <div role="dialog" aria-labelledby="consent-q" className="tile fade-up p-4 sm:p-5" data-testid="consent-prompt">
      <p id="consent-q" className="text-sm font-semibold text-heading">
        Allow Google Gemini to find the elements you describe?
      </p>
      <p className="mt-1 text-[13px] text-muted">
        Only screenshots you capture are sent, never audio. Without it you mark elements yourself. You can change this in
        Settings.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary btn-sm" onClick={() => onChoose(true)} autoFocus>
          Allow and start
        </button>
        <button className="btn-secondary btn-sm" onClick={() => onChoose(false)}>
          Start without Gemini
        </button>
        <button className="btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * What the session panel shows before a session: what Wizard does, the steps and the single Start
 * button. The agent ball floats over the shared tab in a browser-native Picture-in-Picture window
 * (Chrome / Edge); the Wizard pen extension (one-time install) draws the pencil marks on the tab.
 */
export default function SessionStart() {
  const a = useAgent();
  const secure = useSecureContext();
  const mic = useMicPermission();
  const floating = useFloating();
  const pen = useLocalExtension();
  const [askConsent, setAskConsent] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const penOld = pen.state === "present" && !!pen.version && versionLess(pen.version, PEN_VERSION);
  const penReady = pen.state === "present" && !penOld;

  const start = (allow?: boolean) => {
    if (allow === undefined && !a.cloudConsent && !consentAsked()) {
      setAskConsent(true);
      return;
    }
    if (allow !== undefined) {
      try {
        localStorage.setItem(CONSENT_ASKED_KEY, "1");
      } catch {
        /* ignore */
      }
      if (allow) a.setCloudConsent(true);
    }
    setAskConsent(false);
    void a.start(); // still inside the click, so the browser allows the tab picker
    // Same click: float the ball over the tab. If the browser has already spent the click on the tab
    // picker, the live session shows a one-tap "Float over my tab" button instead.
    if (floating.supported) void floating.open();
  };

  return (
    <div className="flex h-full flex-col p-5 sm:p-7" data-testid="session-start">
      <div className="flex items-start gap-3 sm:gap-5">
        <GlassOrb size={112} className="-my-3 -ml-3 hidden sm:block" />
        <div className="min-w-0 flex-1 sm:pt-2">
          <p className="text-eyebrow">New session</p>
          <h2 className="text-title mt-1 sm:text-[24px]" id="session-title" data-testid="session-status">
            Start a session
          </h2>
          <p className="mt-1 max-w-lg text-sm text-muted" data-testid="next-step">
            Share the tab you’re testing and <b className="font-semibold text-heading">describe the problem out loud</b>. Wizard
            marks it on a screenshot and files the report.
          </p>
        </div>
        <SettingsPopover />
      </div>

      <ol className="stagger mt-6 space-y-2.5">
        <li className="tile lift px-4 py-3.5" data-testid="step-pen" data-done={penReady}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <StepNumber n={1} done={penReady} />
            <div className="min-w-0 flex-1 basis-52">
              <p className="text-sm font-medium text-fg">
                {penOld ? "Update the Wizard pen" : penReady ? "Wizard pen" : "Add the Wizard pen"}
              </p>
              <p className="text-[13px] text-faint">
                {penOld
                  ? `Version ${PEN_VERSION} uses the correct addresses for this Wizard download.`
                  : penReady && !pen.connected
                    ? "Open the pen’s Wizard address settings to check the connection or enter your Wizard sign-in password."
                    : "A small Chrome extension that draws Wizard’s pencil marks right on the tab you share."}
              </p>
            </div>
            {pen.state === "checking" ? (
              <span className="text-[13px] text-faint">Checking…</span>
            ) : penReady ? (
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-success">
                <Check size={14} /> Installed{pen.version ? ` · v${pen.version}` : ""}
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <a className="btn-secondary btn-sm" href={PEN_ZIP} download>
                  <Download size={14} /> {penOld ? "Download update" : "Download"}
                </a>
                <button className="btn-link text-[13px]" aria-expanded={howTo} onClick={() => setHowTo((v) => !v)}>
                  {penOld ? "How to update" : "How to install"}
                </button>
              </span>
            )}
          </div>
          {!penReady ? (
            <Reveal open={howTo}>
              <ol className="mt-3 ml-11 list-decimal space-y-1 pl-4 text-[13px] text-muted" data-testid="install-steps">
                <li>Unzip the download into a folder you’ll keep (it contains a <code className="text-fg">wizard-pen</code> folder).</li>
                <li>
                  Open <code className="text-fg">chrome://extensions</code> and turn on <b className="font-medium text-fg">Developer mode</b> (top right).
                </li>
                {penOld ? (
                  <li>Replace the files in the folder Chrome is already using, then click Reload ↻ on the Wizard pen card.</li>
                ) : (
                  <li>Click <b className="font-medium text-fg">Load unpacked</b> and choose the <code className="text-fg">wizard-pen</code> folder.</li>
                )}
              </ol>
            </Reveal>
          ) : null}
        </li>
        <li className="tile lift flex items-center gap-3 px-4 py-3.5" style={{ "--i": 1 } as React.CSSProperties}>
          <StepNumber n={2} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">Choose the tab to test</p>
            <p className="text-[13px] text-faint">Start session opens the tab picker, then asks for the microphone.</p>
          </div>
        </li>
        <li className="tile lift flex items-center gap-3 px-4 py-3.5" style={{ "--i": 2 } as React.CSSProperties} data-testid="step-float">
          <StepNumber n={3} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">Wizard floats over your tab</p>
            <p className="text-[13px] text-faint">
              {floating.supported
                ? "A small always-on-top ball with the conversation and each marked screenshot."
                : "Open this page in Chrome or Edge to float Wizard over your tab. Everything else works here."}
            </p>
          </div>
        </li>
        <li className="tile lift flex items-center gap-3 px-4 py-3.5" style={{ "--i": 3 } as React.CSSProperties}>
          <StepNumber n={4} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">Say “Hey Wizard” and describe the problem</p>
            <p className="text-[13px] text-faint">For example: “circle the Save button, it should be bigger.” The pencil marks it on your tab.</p>
          </div>
        </li>
      </ol>

      <div className="mt-5 space-y-3 empty:hidden">
        {askConsent ? <ConsentPrompt onChoose={(allow) => start(allow)} onCancel={() => setAskConsent(false)} /> : null}
        {!secure ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm text-fg" data-testid="problem">
            <Alert className="shrink-0 text-danger" />
            <span className="min-w-0 flex-1">The microphone and tab sharing only work on the secure version of this page.</span>
            {secureUrl() ? (
              <a className="btn-primary btn-sm" href={secureUrl()!}>
                Open secure version
              </a>
            ) : null}
          </div>
        ) : mic.state === "denied" ? (
          <div role="alert" className="flex items-center gap-3 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm text-fg" data-testid="problem">
            <Alert className="shrink-0 text-danger" />
            <span>Microphone blocked. Click the lock icon in the address bar, allow the microphone, then reload.</span>
          </div>
        ) : null}
      </div>

      {askConsent ? null : (
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-6">
          <button className="btn-primary btn-lg" onClick={() => start()} disabled={!secure}>
            <Play size={15} className="fill-current" /> Start session
          </button>
          <span className="text-[13px] text-faint">Wizard only captures when you ask it to.</span>
        </div>
      )}
    </div>
  );
}
