"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AgentStateName,
  Analysis,
  Annotation,
  ModelStatus,
  ParsedCommand,
  PublicConfig,
  Report,
  ServerEvent,
} from "@/lib/types";
import type { ChatShot } from "@/components/ScreenshotMessage";
import { FREEZE_MS, markPlan } from "@/lib/capturePlan";
import { requestPen } from "@/lib/sharedPen";
import { api, stripAnnotation } from "@/services/api";
import { AgentSocket, type SocketStatus } from "@/services/websocket";
import { useAgentVoice } from "./useAgentVoice";
import { PEN_VERSION, useLocalExtension, versionLess } from "./useEnvironment";
import { useMicrophone } from "./useMicrophone";
import { type CapturedFrame, useScreenCapture } from "./useScreenCapture";
import { useWakeWord } from "./useWakeWord";

export interface ToastAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

export interface Toast {
  id: number;
  level: "info" | "warning" | "error" | "success";
  message: string;
  actions?: ToastAction[];
  /** ms until it dismisses itself (the toast runs the timer so hovering can pause it) */
  duration: number;
}

export interface TranscriptInfo {
  text: string;
  language: string;
  processingSeconds: number;
  at: number;
  provider?: "groq" | "local";
}

export interface ChatTurn {
  id: number;
  role: "user" | "agent";
  text: string;
  at: number;
  meta?: string;
  /** an annotated screenshot shown as a visual message */
  shot?: ChatShot;
}

/** One capture → inspect → mark → deliver run, driven by real pipeline events. */
export type CapturePhase = "capturing" | "inspecting" | "marking" | "done" | "error";
export interface CaptureRun {
  id: number;
  phase: CapturePhase;
  /** the frame grabbed from the shared tab (local blob URL) — shown frozen while the AI works */
  frameUrl: string | null;
  width: number;
  height: number;
  target: string | null;
  instruction: string;
  report: Report | null;
  analysis: Analysis | null;
  error: string | null;
  startedAt: number;
  markOnTab?: boolean;
  firstMarkIndex?: number;
}

export interface LogEntry {
  at: number;
  text: string;
}

const CONSENT_KEY = "vva.cloudConsent";
const CHAT_KEY = "vva.chat";

/** Long conversations drop old text first; report cards stay (up to 12) so the images remain. */
function trimChat(turns: ChatTurn[]): ChatTurn[] {
  const shots = turns.filter((t) => t.shot).slice(-12);
  const texts = turns.filter((t) => !t.shot).slice(-40);
  const keep = new Set([...shots, ...texts]);
  return turns.filter((t) => keep.has(t));
}

export function useVoiceAgent() {
  const [running, setRunning] = useState(false);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("disconnected");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [models, setModels] = useState<ModelStatus | null>(null);
  const [agentState, setAgentState] = useState<AgentStateName>("IDLE");
  const [detail, setDetail] = useState("Agent is stopped.");
  const [listening, setListening] = useState(false);
  const [speechActive, setSpeechActive] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptInfo | null>(null);
  const [command, setCommand] = useState<ParsedCommand | null>(null);
  const [lastShot, setLastShot] = useState<{ url: string; width: number; height: number; at: number } | null>(null);
  const [draft, setDraft] = useState<Report | null>(null);
  const [draftAnnotations, setDraftAnnotationsState] = useState<Annotation[]>([]);
  const [draftTitle, setDraftTitle] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [cloudConsent, setCloudConsentState] = useState(false);
  const [saving, setSaving] = useState(false);
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [followup, setFollowup] = useState(false);
  const chatId = useRef(0);
  const [run, setRunState] = useState<CaptureRun | null>(null);
  const runRef = useRef<CaptureRun | null>(null);
  const runTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const runSeq = useRef(0);
  const pendingShots = useRef(new Set<ChatShot>());
  const captureRef = useRef<string | null>(null);
  const draftCapture = useRef<{ reportId: string; captureId: string | null; count: number } | null>(null);
  const lastCmdRef = useRef<ParsedCommand | null>(null);

  const socketRef = useRef<AgentSocket | null>(null);
  const sessionRef = useRef<string | null>(null);
  const framesRef = useRef<Map<string, Promise<CapturedFrame>>>(new Map());
  const draftRef = useRef<Report | null>(null);
  const annotationsRef = useRef<Annotation[]>([]);
  const titleRef = useRef("");
  const consentRef = useRef(false);
  const toastId = useRef(0);

  const wake = useWakeWord(config);
  const pen = useLocalExtension();
  const penAvailable = useRef(false);
  penAvailable.current = !!pen.version && !versionLess(pen.version, PEN_VERSION);
  // agent's spoken replies; tell the backend while audio plays so it ignores the mic
  const voice = useAgentVoice((playing) => socketRef.current?.send({ type: "playback", playing }));
  const wakeEnabledRef = useRef(wake.enabled);
  wakeEnabledRef.current = wake.enabled;

  // ------------------------------------------------------------------ helpers
  const toast = useCallback((level: Toast["level"], message: string, actions?: ToastAction[]) => {
    const id = ++toastId.current;
    const duration = level === "error" ? 8000 : actions ? 7000 : 5000;
    setToasts((t) => [...t.slice(-3), { id, level, message, actions, duration }]);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const addChat = useCallback((role: ChatTurn["role"], text: string, meta?: string, shot?: ChatShot) => {
    if (!text.trim() && !shot) return;
    setChat((c) => trimChat([...c, { id: ++chatId.current, role, text, meta, shot, at: Date.now() }]));
  }, []);

  /** Draft → saved / discarded: the report card in the conversation shows it. */
  const setShotStatus = useCallback((reportId: string, status: NonNullable<ChatShot["status"]>) => {
    for (const shot of pendingShots.current) {
      if (shot.reportId === reportId) shot.status = status;
    }
    if (penAvailable.current && status !== "draft") void requestPen({ action: "clear", reportId });
    setChat((c) =>
      c.map((t) => (t.shot && t.shot.reportId === reportId && t.shot.status !== status ? { ...t, shot: { ...t.shot, status } } : t)),
    );
  }, []);

  // the conversation (with its report cards) survives a page refresh in this browser tab
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(CHAT_KEY) || "[]") as ChatTurn[];
      if (Array.isArray(saved) && saved.length) {
        chatId.current = Math.max(...saved.map((t) => t.id || 0));
        setChat(trimChat(saved));
      }
    } catch {
      /* storage unavailable: start empty */
    }
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_KEY, JSON.stringify(chat));
    } catch {
      /* ignore */
    }
  }, [chat]);

  const setRun = useCallback((r: CaptureRun | null) => {
    const prev = runRef.current;
    if (prev?.frameUrl && prev.frameUrl !== r?.frameUrl) {
      const old = prev.frameUrl;
      setTimeout(() => URL.revokeObjectURL(old), 2000); // let the exit animation finish first
    }
    runRef.current = r;
    setRunState(r);
  }, []);
  const clearRunTimers = useCallback(() => {
    runTimers.current.forEach(clearTimeout);
    runTimers.current = [];
  }, []);
  const patchRun = useCallback(
    (id: number, patch: Partial<CaptureRun>) => {
      const cur = runRef.current;
      if (cur && cur.id === id) setRun({ ...cur, ...patch });
    },
    [setRun],
  );
  const dismissRun = useCallback(() => {
    clearRunTimers();
    setRun(null);
  }, [clearRunTimers, setRun]);

  const addLog = useCallback((text: string) => {
    setLog((l) => [{ at: Date.now(), text }, ...l].slice(0, 40));
  }, []);

  const setDraftAnnotations = useCallback((anns: Annotation[]) => {
    annotationsRef.current = anns;
    setDraftAnnotationsState(anns);
  }, []);

  const setTitle = useCallback((t: string) => {
    titleRef.current = t;
    setDraftTitle(t);
  }, []);

  const applyDraft = useCallback(
    (r: Report | null) => {
      draftRef.current = r;
      setDraft(r);
      setDraftAnnotations(r ? r.annotations : []);
      setTitle(r ? r.title : "");
    },
    [setDraftAnnotations, setTitle],
  );

  useEffect(() => {
    try {
      setCloudConsentState(localStorage.getItem(CONSENT_KEY) === "1");
      consentRef.current = localStorage.getItem(CONSENT_KEY) === "1";
    } catch {
      /* ignore */
    }
    api.config().then(setConfig).catch(() => undefined);
  }, []);

  // ------------------------------------------------------------------ media
  const mic = useMicrophone((buf) => socketRef.current?.sendAudio(buf));
  const screen = useScreenCapture(() => {
    socketRef.current?.send({ type: "session.update", screen_sharing: false });
    toast("warning", "Screen sharing stopped. Click “Share tab” to resume capturing.");
    addLog("Screen sharing stopped");
  });
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => {
    socketRef.current?.send({ type: "session.update", screen_sharing: screen.isSharing });
    if (!screen.isSharing) {
      captureRef.current = null;
      draftCapture.current = null;
      framesRef.current.clear();
      if (penAvailable.current) void requestPen({ action: "clear" });
    }
  }, [screen.isSharing]);

  // ------------------------------------------------------------------ save / discard
  const saveDraft = useCallback(
    async (opts: { fromVoice?: boolean } = {}) => {
      const d = draftRef.current;
      if (!d) return;
      setSaving(true);
      if (!opts.fromVoice) socketRef.current?.send({ type: "report.saving", report_id: d.id });
      try {
        const saved = await api.updateReport(d.id, {
          title: titleRef.current || d.title,
          annotations: annotationsRef.current.map(stripAnnotation),
          status: "saved",
        });
        socketRef.current?.send({ type: "report.saved", report_id: d.id });
        setShotStatus(d.id, "saved");
        applyDraft(null);
        setAnalysis(null);
        toast("success", `Report saved: ${saved.title}`, [
          { label: "View", href: `/reports/${saved.id}` },
          { label: "Undo", onClick: () => void undoSaveRef.current(saved.id) },
        ]);
        addLog(`Report ${saved.id.slice(0, 8)} saved`);
        window.dispatchEvent(new CustomEvent("vva:reports-changed"));
      } catch (err) {
        const message = (err as Error).message;
        socketRef.current?.send({ type: "report.save_failed", report_id: d.id, message });
        toast("error", `Saving failed: ${message}`);
      } finally {
        setSaving(false);
      }
    },
    [applyDraft, toast, addLog, setShotStatus],
  );

  // "Undo" on the saved toast: put the report back into draft review.
  const undoSave = useCallback(
    async (id: string) => {
      try {
        const r = await api.updateReport(id, { status: "draft" });
        applyDraft(r);
        setShotStatus(r.id, "draft");
        socketRef.current?.send({ type: "draft.attach", report_id: r.id });
        addLog(`Report ${id.slice(0, 8)} moved back to draft`);
        window.dispatchEvent(new CustomEvent("vva:reports-changed"));
      } catch (err) {
        toast("error", `Undo failed: ${(err as Error).message}`);
      }
    },
    [applyDraft, addLog, toast, setShotStatus],
  );
  const undoSaveRef = useRef(undoSave);
  undoSaveRef.current = undoSave;

  const discardDraft = useCallback(async () => {
    const d = draftRef.current;
    if (!d) return;
    try {
      await api.deleteReport(d.id);
    } catch {
      /* already gone */
    }
    socketRef.current?.send({ type: "draft.discarded", report_id: d.id });
    setShotStatus(d.id, "discarded");
    applyDraft(null);
    setAnalysis(null);
    addLog("Draft discarded");
    window.dispatchEvent(new CustomEvent("vva:reports-changed"));
  }, [applyDraft, addLog, setShotStatus]);

  // ------------------------------------------------------------------ screenshot handling
  const grabFrame = useCallback(async (): Promise<CapturedFrame> => {
    const frame = await screenRef.current.captureFrame(penAvailable.current);
    setLastShot((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return { url: URL.createObjectURL(frame.blob), width: frame.width, height: frame.height, at: frame.capturedAt };
    });
    return frame;
  }, []);

  const handleScreenshotRequest = useCallback(
    async (requestId: string, utteranceId: string) => {
      const sid = sessionRef.current;
      if (!sid) return;
      captureRef.current = null;
      try {
        // Prefer the frame grabbed the moment the user finished speaking this instruction.
        const pending = framesRef.current.get(utteranceId) ?? grabFrame();
        framesRef.current.delete(utteranceId);
        const frame = await pending;
        captureRef.current = frame.penCaptureId;
        // the frame is in hand: freeze it on the capture stage while it uploads and the AI inspects it
        clearRunTimers();
        const id = ++runSeq.current;
        const cmd = lastCmdRef.current;
        setRun({
          id,
          phase: "capturing",
          frameUrl: URL.createObjectURL(frame.blob),
          width: frame.width,
          height: frame.height,
          target: cmd?.target ?? null,
          instruction: cmd?.comment || cmd?.requested_change || cmd?.raw_text || "",
          report: null,
          analysis: null,
          error: null,
          startedAt: Date.now(),
        });
        runTimers.current.push(
          setTimeout(() => {
            if (runRef.current?.id === id && runRef.current.phase === "capturing") patchRun(id, { phase: "inspecting" });
          }, FREEZE_MS),
        );
        await api.uploadScreenshot(sid, requestId, frame.blob, null);
        addLog(`Screenshot ${frame.width}×${frame.height} uploaded`);
      } catch (err) {
        const reason = (err as Error).message || "capture failed";
        const cur = runRef.current;
        if (cur && (cur.phase === "capturing" || cur.phase === "inspecting")) {
          clearRunTimers();
          patchRun(cur.id, { phase: "error", error: `Couldn’t capture the tab: ${reason}` });
        }
        socketRef.current?.send({ type: "screenshot.unavailable", request_id: requestId, reason });
      }
    },
    [grabFrame, addLog, clearRunTimers, setRun, patchRun],
  );

  // ------------------------------------------------------------------ server events
  const onEvent = useCallback(
    (e: ServerEvent) => {
      switch (e.type) {
        case "session.ready":
          sessionRef.current = e.session_id;
          setSessionId(e.session_id);
          setConfig(e.config);
          setModels(e.models);
          socketRef.current?.send({
            type: "session.start",
            cloud_consent: consentRef.current,
            wake_word_enabled: wakeEnabledRef.current,
            screen_sharing: screenRef.current.isSharing,
          });
          if (draftRef.current) socketRef.current?.send({ type: "draft.attach", report_id: draftRef.current.id });
          break;
        case "models.status":
          setModels(e.models);
          break;
        case "agent.state":
          setAgentState(e.state);
          setDetail(e.detail);
          setListening(e.listening);
          if (e.state !== "RECORDING") setSpeechActive(false);
          break;
        case "wake.detected":
          wake.onDetected({ engine: e.engine, phrase: e.phrase, score: e.score });
          voice.chime();
          addLog(`Wake phrase “${e.phrase}” detected (${e.engine}, ${e.score.toFixed(2)})`);
          break;
        case "vad.speech":
          setSpeechActive(e.active);
          break;
        case "recording.started":
          setTranscript(null);
          setCommand(null);
          setFollowup(!!e.followup);
          addLog(e.manual ? "Manual recording started" : "Recording instruction…");
          break;
        case "recording.ended":
          // Capture the frame right when the instruction ends so it matches what the user saw.
          if (screenRef.current.isSharing && e.reason !== "no_speech") {
            const p = grabFrame();
            p.catch(() => undefined);
            framesRef.current.set(e.utterance_id, p);
            setTimeout(() => framesRef.current.delete(e.utterance_id), 60_000);
          }
          break;
        case "transcription.result":
          setTranscript({
            text: e.text,
            language: e.language,
            processingSeconds: e.processing_seconds,
            at: Date.now(),
            provider: e.provider,
          });
          addChat("user", e.text, `${e.provider === "groq" ? "Groq" : "local"} · ${e.processing_seconds.toFixed(1)}s`);
          addLog(`Transcribed in ${e.processing_seconds.toFixed(1)}s: “${e.text}”`);
          break;
        case "command.parsed":
          setCommand(e.command);
          lastCmdRef.current = e.command;
          break;
        case "screenshot.request":
          void handleScreenshotRequest(e.request_id, e.utterance_id);
          break;
        case "draft.ready": {
          applyDraft(e.report);
          setAnalysis(e.analysis);
          const r = e.report;
          const previous = draftCapture.current?.reportId === r.id ? draftCapture.current : null;
          const captureId = captureRef.current ?? previous?.captureId ?? null;
          captureRef.current = null;
          draftCapture.current = { reportId: r.id, captureId, count: r.annotations.length };
          const offset = e.appended ? previous?.count ?? Math.max(0, r.annotations.length - 1) : 0;
          const shown = r.annotations.slice(offset);
          const cur = runRef.current;
          clearRunTimers();
          const reuse = cur && (cur.phase === "capturing" || cur.phase === "inspecting") && !cur.report;
          const id = reuse ? cur.id : ++runSeq.current;
          const instruction = (reuse && cur.instruction) || lastCmdRef.current?.comment || r.requested_change || r.transcription;
          setRun({
            id,
            phase: "inspecting",
            frameUrl: reuse ? cur.frameUrl : null,
            width: r.image_width,
            height: r.image_height,
            target: cur?.target ?? lastCmdRef.current?.target ?? null,
            instruction,
            report: { ...r, annotations: shown },
            firstMarkIndex: offset + 1,
            analysis: e.analysis,
            error: null,
            startedAt: reuse ? cur.startedAt : Date.now(),
          });
          const shot: ChatShot = {
            reportId: r.id,
            title: r.title,
            transcription: r.transcription,
            width: r.image_width,
            height: r.image_height,
            originalUrl: r.original_url,
            annotatedUrl: r.annotated_url,
            annotations: r.annotations,
            status: r.status === "saved" ? "saved" : "draft",
          };
          pendingShots.current.add(shot);
          void (async () => {
            const live = captureId && shown.length && penAvailable.current && await screenRef.current.confirmPenCapture(captureId)
              ? await requestPen<{ duration: number }>({
                  action: "draw", id: captureId, marks: shown, width: r.image_width, height: r.image_height,
                  reportId: r.id, firstIndex: offset + 1, instruction,
                })
              : null;
            const markOnTab = !!live && Number.isFinite(live.duration);
            patchRun(id, { phase: "marking", markOnTab });
            const duration = markOnTab ? live.duration : markPlan(shown, r.image_width, r.image_height, offset + 1).total;
            setTimeout(() => {
              patchRun(id, { phase: "done" });
              pendingShots.current.delete(shot);
              addChat("agent", "", undefined, shot);
              setTimeout(() => {
                if (runRef.current?.id === id && runRef.current.phase === "done") setRun(null);
              }, 12_000);
            }, duration);
          })();
          if (e.analysis && e.analysis.status !== "success") toast("warning", e.analysis.message);
          addLog(
            `${e.appended ? "Annotation added to" : "Draft"} ${e.report.id.slice(0, 8)} — ${e.report.annotations.length} annotation(s)`,
          );
          window.dispatchEvent(new CustomEvent("vva:reports-changed"));
          break;
        }
        case "report.status":
          setShotStatus(e.report_id, e.status);
          break;
        case "draft.discarded":
          if (draftRef.current?.id === e.report_id) {
            applyDraft(null);
            setAnalysis(null);
          }
          break;
        case "report.save_requested":
          if (draftRef.current?.id === e.report_id) void saveDraft({ fromVoice: true });
          break;
        case "agent.say":
          addChat("agent", e.text);
          voice.say(e.text, e.audio_url);
          break;
        case "notice":
          toast(e.level === "warning" ? "warning" : "info", e.message);
          break;
        case "error": {
          const cur = runRef.current;
          if (cur && (cur.phase === "capturing" || cur.phase === "inspecting")) {
            clearRunTimers();
            patchRun(cur.id, { phase: "error", error: e.message });
            runTimers.current.push(setTimeout(() => runRef.current?.id === cur.id && setRun(null), 10_000));
          }
          toast("error", e.message);
          addLog(`Error (${e.code}): ${e.message}`);
          break;
        }
        case "pong":
          break;
      }
    },
    [wake, voice, addChat, addLog, grabFrame, handleScreenshotRequest, applyDraft, saveDraft, toast, clearRunTimers, setRun, patchRun, setShotStatus],
  );
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  // ------------------------------------------------------------------ controls
  const shareScreen = useCallback(async () => {
    const ok = await screen.start();
    if (ok) addLog("Sharing browser tab");
    return ok;
  }, [screen, addLog]);

  const start = useCallback(async () => {
    if (running) return;
    // Ask for the tab first while we still hold the click's user activation,
    // then the microphone (its permission prompt does not need activation).
    if (!screen.isSharing) {
      // the agent asks for the tab itself, out loud and in the chat, as the picker opens
      // (browser voice: the backend isn't connected yet, and it needs no network)
      const ask = "Select the tab you want to present.";
      addChat("agent", ask);
      voice.say(ask, null);
      await shareScreen();
    }
    const micOk = await mic.start();
    if (!micOk) {
      toast("error", "Microphone unavailable — the agent cannot listen. You can still type commands.");
    }
    const socket = new AgentSocket({
      onEvent: (e) => onEventRef.current(e),
      onStatus: (s) => {
        setSocketStatus(s);
        if (s === "reconnecting") {
          setAgentState("ERROR");
          setDetail("Connection to Wizard lost — reconnecting…");
        }
      },
    });
    socketRef.current = socket;
    socket.connect();
    setRunning(true);
    addLog("Agent started");
  }, [running, screen.isSharing, shareScreen, mic, toast, addLog, addChat, voice]);

  const stop = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    sessionRef.current = null;
    mic.stop();
    screen.stop();
    voice.stop();
    dismissRun();
    setRunning(false);
    setSessionId(null);
    setAgentState("IDLE");
    setDetail("Agent is stopped.");
    setListening(false);
    setSpeechActive(false);
    addLog("Agent stopped");
  }, [mic, screen, voice, addLog, dismissRun]);

  useEffect(() => () => socketRef.current?.close(), []);

  const setCloudConsent = useCallback((v: boolean) => {
    consentRef.current = v;
    setCloudConsentState(v);
    try {
      localStorage.setItem(CONSENT_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
    socketRef.current?.send({ type: "session.update", cloud_consent: v });
  }, []);

  const setWakeEnabled = useCallback(
    (v: boolean) => {
      wake.setEnabled(v);
      socketRef.current?.send({ type: "session.update", wake_word_enabled: v });
    },
    [wake],
  );

  /** Reconnect the backend socket right away instead of waiting for the next backoff retry. */
  const retryConnection = useCallback(() => {
    if (!socketRef.current) return;
    const old = socketRef.current;
    const socket = new AgentSocket({
      onEvent: (e) => onEventRef.current(e),
      onStatus: (s) => {
        setSocketStatus(s);
        if (s === "reconnecting") {
          setAgentState("ERROR");
          setDetail("Connection to Wizard lost — reconnecting…");
        }
      },
    });
    old.close();
    socketRef.current = socket;
    socket.connect();
    addLog("Reconnecting to Wizard");
  }, [addLog]);

  const recordStart = useCallback(() => socketRef.current?.send({ type: "record.start" }), []);
  const recordStop = useCallback(() => socketRef.current?.send({ type: "record.stop" }), []);
  const cancel = useCallback(() => socketRef.current?.send({ type: "agent.cancel" }), []);
  const captureNow = useCallback(() => {
    if (!screen.isSharing) {
      toast("warning", "Share a browser tab first.");
      return;
    }
    socketRef.current?.send({ type: "capture.manual" });
  }, [screen.isSharing, toast]);
  const sendText = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      if (!socketRef.current?.send({ type: "command.text", text: text.trim() })) {
        toast("warning", "Start the agent first.");
        return;
      }
      setTranscript({ text: text.trim(), language: "typed", processingSeconds: 0, at: Date.now() });
      addChat("user", text.trim(), "typed");
    },
    [toast, addChat],
  );

  return {
    running,
    socketStatus,
    sessionId,
    config,
    models,
    agentState,
    detail,
    listening,
    speechActive,
    transcript,
    command,
    lastShot,
    draft,
    draftAnnotations,
    draftTitle,
    analysis,
    toasts,
    log,
    cloudConsent,
    saving,
    mic,
    screen,
    wake,
    voice,
    chat,
    followup,
    run,
    dismissRun,
    start,
    stop,
    shareScreen,
    stopShare: screen.stop,
    recordStart,
    recordStop,
    cancel,
    captureNow,
    sendText,
    setCloudConsent,
    setWakeEnabled,
    setDraftAnnotations,
    setDraftTitle: setTitle,
    saveDraft,
    discardDraft,
    dismissToast,
    retryConnection,
  };
}

export type VoiceAgent = ReturnType<typeof useVoiceAgent>;
