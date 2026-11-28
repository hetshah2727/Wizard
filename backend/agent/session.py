"""Per-connection voice agent: the end-to-end state machine.

listen ──wake──▶ record ──silence──▶ transcribe ─▶ parse ─▶ capture ─▶ vision ─▶ annotate ─▶ draft
   ▲                                                                                        │
   └──────────────── save / cancel / follow-up annotation commands (by voice or UI) ◀────────┘
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import numpy as np

from agent.runtime import registry
from audio.groq_client import groq_stt_enabled, groq_transcriber, synthesize
from audio.agc import QuietBoost
from audio.transcription import TranscriptionError, transcriber, wake_transcriber
from audio.vad import SAMPLE_RATE, SpeechSegmenter
from audio.wake_word import OpenWakeWordDetector, match_wake_phrase
from capture.image_processor import ProcessedImage
from config import settings
from database import SessionLocal
from intelligence.command_parser import focus_command, mask_profanity, parse_command
from intelligence.schemas import (
    AnnotationType,
    BBox,
    CursorHint,
    Intent,
    ParsedCommand,
    VisionElement,
    VisionRequest,
    VisionResult,
    VisionStatus,
)
from intelligence.vision_provider import locate_elements
from realtime.events import (
    AgentCancel, AgentState, CaptureManual, CommandText, DraftAttach, DraftDiscarded, Ping, Playback, RecordStart,
    RecordStop, ReportSaved, ReportSaveFailed, ReportSaving, ScreenshotUnavailable, SessionStart,
    SessionUpdate, ev,
)
from reports import manager
from storage.local_storage import get_storage

logger = logging.getLogger(__name__)

SendFn = Callable[[dict], Awaitable[None]]
SCREENSHOT_TIMEOUT_S = 15.0
SAVE_TIMEOUT_S = 30.0


class AgentError(Exception):
    def __init__(self, code: str, message: str, recoverable: bool = True):
        super().__init__(message)
        self.code, self.message, self.recoverable = code, message, recoverable


@dataclass
class Screenshot:
    image: ProcessedImage
    cursor: CursorHint | None


class AgentSession:
    def __init__(self, session_id: str, send: SendFn) -> None:
        self.id = session_id
        self._send_raw = send
        self._send_lock = asyncio.Lock()
        self.state = AgentState.IDLE
        self.detail = ""
        self.cloud_consent = False
        self.wake_enabled = True
        self.screen_sharing = False
        self.started = False
        self.closed = False
        self.draft_id: str | None = None

        self.mode = "idle"  # idle | listen | record | busy
        self._audio_q: asyncio.Queue[bytes] = asyncio.Queue(maxsize=400)
        self._tasks: set[asyncio.Task] = set()
        self._audio_task: asyncio.Task | None = None
        self._job: asyncio.Task | None = None
        self._pending_shots: dict[str, asyncio.Future] = {}
        self._save_timer: asyncio.Task | None = None

        self._oww: OpenWakeWordDetector | None = None
        self._boost = QuietBoost(max_gain=settings.input_max_gain)
        self._wake_seg: SpeechSegmenter | None = None
        self._cmd_seg: SpeechSegmenter | None = None
        self._since_wake_seg: deque[np.ndarray] = deque()
        self._since_wake_samples = 0
        self._wake_check_running = False
        self._post_check_audio: list[np.ndarray] = []
        self._post_check_samples = 0

        self._utterance_id = ""
        self._record_samples = 0
        self._record_speech_seen = False
        self._record_manual = False
        self._record_seed: np.ndarray | None = None
        self._record_followup = False
        self._record_followup_limit: float | None = None

        # spoken replies: mic audio is ignored while the agent talks (no self-triggering);
        # if the reply asked a question, we listen for the answer without the wake word.
        self._playing = False
        self._greeted_share = False  # greeted for the current screen share
        self._followup_force = False  # the pending question listens even with the wake word off
        self._followup_limit: float | None = None  # per-question answer window (seconds)
        self._playing_since = 0.0
        self._followup_pending = False

    # ------------------------------------------------------------------ plumbing
    async def send(self, event: dict) -> None:
        if self.closed:
            return
        async with self._send_lock:
            try:
                await self._send_raw(event)
            except Exception:  # socket gone; the receive loop will clean up
                self.closed = True

    def _spawn(self, coro) -> asyncio.Task:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    async def set_state(self, state: AgentState, detail: str = "") -> None:
        self.state, self.detail = state, detail
        await self.send(ev("agent.state", state=state.value, detail=detail,
                           listening=self.mode == "listen" and self.wake_enabled, draft_id=self.draft_id,
                           screen_sharing=self.screen_sharing))

    async def close(self) -> None:
        self.closed = True
        for fut in self._pending_shots.values():
            if not fut.done():
                fut.cancel()
        for t in list(self._tasks):
            t.cancel()
        if self._audio_task:
            self._audio_task.cancel()

    # ------------------------------------------------------------------ client events
    async def handle_event(self, event) -> None:
        if isinstance(event, SessionStart):
            self.cloud_consent, self.wake_enabled = event.cloud_consent, event.wake_word_enabled
            self.screen_sharing = event.screen_sharing
            self._spawn(self._start())  # may wait for models; never block the receive loop
        elif isinstance(event, SessionUpdate):
            if event.cloud_consent is not None:
                self.cloud_consent = event.cloud_consent
            if event.wake_word_enabled is not None:
                self.wake_enabled = event.wake_word_enabled
            if event.screen_sharing is not None:
                was_sharing = self.screen_sharing
                self.screen_sharing = event.screen_sharing
                if self.screen_sharing and not was_sharing:
                    self._greeted_share = False
                    self._spawn(self._greet_share())
                if not self.screen_sharing:
                    self._greeted_share = False
                    for rid, fut in list(self._pending_shots.items()):
                        if not fut.done():
                            fut.set_exception(AgentError("screen_share_ended", "Screen sharing was stopped."))
            if self.started:  # re-broadcast so the on-page assistant shows/hides with screen sharing
                await self.set_state(self.state, self.detail)
        elif isinstance(event, RecordStart):
            await self._manual_record_start()
        elif isinstance(event, RecordStop):
            if self.mode == "record" and self._cmd_seg is not None:
                audio = self._cmd_seg.force_end()
                self._finish(audio, "manual_stop")
        elif isinstance(event, CommandText):
            if self._busy():
                await self.send(ev("notice", level="warning", message="Agent is busy; try again in a moment."))
                return
            self.mode = "busy"
            uid = uuid.uuid4().hex[:12]
            self._job = self._spawn(self._run_job(self._handle_text(event.text.strip(), uid, None, "text")))
        elif isinstance(event, CaptureManual):
            if self._busy():
                return
            self.mode = "busy"
            cmd = ParsedCommand(intent=Intent.CAPTURE_SCREEN, requires_capture=True, raw_text="(manual capture)")
            self._job = self._spawn(self._run_job(self._execute(cmd, uuid.uuid4().hex[:12], None, "manual")))
        elif isinstance(event, ScreenshotUnavailable):
            fut = self._pending_shots.get(event.request_id)
            if fut and not fut.done():
                fut.set_exception(AgentError("screenshot_unavailable", event.reason or "Screenshot unavailable."))
        elif isinstance(event, DraftAttach):
            self.draft_id = await asyncio.to_thread(self._valid_draft, event.report_id) if event.report_id else None
            if self.mode == "listen":
                await self._back_to_listening()
        elif isinstance(event, ReportSaving):
            self.mode = "busy"
            await self.set_state(AgentState.SAVING_REPORT, "Saving report…")
            self._arm_save_timeout()
        elif isinstance(event, ReportSaved):
            self._cancel_save_timer()
            if event.report_id == self.draft_id:
                self.draft_id = None
            await self.send(ev("report.status", report_id=event.report_id, status="saved"))
            self.mode = "busy"
            await self.set_state(AgentState.COMPLETED, "Report saved.")
            self._say_soon("Report saved.")
            self._spawn(self._delayed_listen(2.5, AgentState.COMPLETED))
        elif isinstance(event, ReportSaveFailed):
            self._cancel_save_timer()
            await self._fail(AgentError("save_failed", event.message or "Saving the report failed."))
        elif isinstance(event, DraftDiscarded):
            if event.report_id == self.draft_id:
                self.draft_id = None
            await self.send(ev("report.status", report_id=event.report_id, status="discarded"))
            if self.mode in ("listen", "idle") or self.state == AgentState.AWAITING_CONFIRMATION:
                await self._back_to_listening()
        elif isinstance(event, AgentCancel):
            await self._cancel_current()
        elif isinstance(event, Playback):
            if event.playing:
                self._playing, self._playing_since = True, time.monotonic()
            else:
                self._playing = False
                if self._followup_pending and self.mode == "listen" and (self.wake_enabled or self._followup_force):
                    self._followup_pending = False
                    await self._begin_recording(manual=False, followup=True)
                self._followup_pending = False
                self._followup_force = False
        elif isinstance(event, Ping):
            await self.send(ev("pong", t=event.t))

    def _valid_draft(self, report_id: str) -> str | None:
        with SessionLocal() as db:
            r = manager.get_report(db, report_id)
            return r.id if r is not None and r.status == "draft" else None

    def _busy(self) -> bool:
        return self.mode in ("busy", "record") or (self._job is not None and not self._job.done())

    # ------------------------------------------------------------------ lifecycle
    async def _start(self) -> None:
        if self.started:
            return
        self.started = True
        self._audio_task = self._spawn(self._audio_loop())
        if not registry.ready_event.is_set():
            await self.set_state(AgentState.IDLE, "Loading local speech models (first run downloads them)…")
            await registry.ready_event.wait()
            await self.send(ev("models.status", models=registry.snapshot()))
        if not registry.speech_ready:
            await self.set_state(AgentState.ERROR, "Speech models failed to load — see backend logs. "
                                 "Typed commands and manual capture still work.")
            self.mode = "idle"
            return
        self._wake_seg = SpeechSegmenter(
            threshold=settings.vad_threshold, neg_threshold=settings.vad_neg_threshold,
            min_speech_ms=settings.vad_min_speech_ms, silence_ms=settings.wake_segment_silence_ms,
            pad_ms=settings.speech_pad_ms, max_segment_s=10.0)
        if registry.oww_ready:
            try:
                self._oww = await asyncio.to_thread(OpenWakeWordDetector)
            except Exception as exc:
                logger.warning("openWakeWord unavailable for session: %s", exc)
        await self._back_to_listening()
        if self.screen_sharing:
            await self._greet_share()

    async def _greet_share(self) -> None:
        """Tab sharing just started: greet the user and listen for their answer (no wake word needed)."""
        if (self._greeted_share or not settings.share_greeting or not self.started or self.closed
                or not registry.speech_ready or self._wake_seg is None or self.mode != "listen" or self._busy()):
            return  # not ready yet (_start greets once models are loaded) or busy with a command
        self._greeted_share = True
        self._followup_limit = settings.share_greeting_reply_seconds
        await self._say(settings.share_greeting, expects_reply=True, force_listen=True)

    async def _back_to_listening(self) -> None:
        if self.closed:
            return
        self.mode = "listen"
        self._cmd_seg = None
        if self._wake_seg:
            self._wake_seg.reset()
        if self._oww:
            self._oww.reset()
        self._since_wake_seg.clear()
        self._since_wake_samples = 0
        if self.draft_id:
            await self.set_state(AgentState.AWAITING_CONFIRMATION,
                                 "Review the annotation. Say the wake phrase + “save this report”, or edit and save.")
        else:
            await self.set_state(AgentState.WAITING_FOR_WAKE_WORD, self._listening_hint())

    def _listening_hint(self) -> str:
        if not self.wake_enabled:
            return "Wake word disabled — use “Record command”."
        names = []
        if registry.transcript_wake_ready:
            names.append(f"“{settings.wake_phrase.title()}”")
        if self._oww:
            names += [f"“{m.replace('_', ' ').title()}”" for m in settings.wake_model_list if "/" not in m and "\\" not in m]
        names = list(dict.fromkeys(names))  # a phrase that is also a model name is only said once
        return f"Say {' or '.join(names) or 'the wake word'} to start."

    async def _delayed_listen(self, delay: float, only_if: AgentState) -> None:
        await asyncio.sleep(delay)
        if self.state == only_if and not (self._job and not self._job.done()):
            await self._back_to_listening()

    async def _cancel_current(self) -> None:
        if self._job and not self._job.done():
            self._job.cancel()
        for fut in self._pending_shots.values():
            if not fut.done():
                fut.cancel()
        self._pending_shots.clear()
        await self.send(ev("notice", level="info", message="Cancelled."))
        await self._back_to_listening()

    def _arm_save_timeout(self) -> None:
        self._cancel_save_timer()

        async def _timeout():
            await asyncio.sleep(SAVE_TIMEOUT_S)
            if self.state == AgentState.SAVING_REPORT:
                await self._fail(AgentError("save_timeout", "Saving the report timed out."))

        self._save_timer = self._spawn(_timeout())

    def _cancel_save_timer(self) -> None:
        if self._save_timer and not self._save_timer.done():
            self._save_timer.cancel()

    # ------------------------------------------------------------------ audio path
    def push_audio(self, data: bytes) -> None:
        if self.mode not in ("listen", "record") or len(data) % 2:
            return
        if self._playing:  # agent is speaking: don't let it hear (and wake/record) itself
            if time.monotonic() - self._playing_since < 30:
                return
            self._playing = False  # safety: browser never reported the end of playback
        try:
            self._audio_q.put_nowait(data)
        except asyncio.QueueFull:  # processing fell behind; dropping is better than lag
            try:
                self._audio_q.get_nowait()
                self._audio_q.put_nowait(data)
            except (asyncio.QueueEmpty, asyncio.QueueFull):
                pass

    async def _audio_loop(self) -> None:
        while not self.closed:
            data = await self._audio_q.get()
            mode = self.mode
            if mode not in ("listen", "record"):
                continue
            pcm = np.frombuffer(data, dtype="<i2").copy()
            try:
                actions = await asyncio.to_thread(self._process_audio_sync, pcm, mode)
            except Exception:
                logger.exception("audio processing failed")
                continue
            for action in actions:
                if self.mode != mode:  # state changed while we were processing
                    break
                await self._apply(action)

    def _process_audio_sync(self, pcm: np.ndarray, mode: str) -> list[tuple]:
        f = pcm.astype(np.float32) / 32768.0
        if self._boost.enabled:  # soft voices: raise quiet speech before wake/VAD/transcription
            f = self._boost(f)
            pcm = np.round(f * 32767).astype(np.int16)
        actions: list[tuple] = []
        if mode == "listen":
            if not self.wake_enabled:
                return actions
            if self._oww is not None:
                hit = self._oww.feed(pcm)
                if hit:
                    return [("wake", "openwakeword", hit[0], hit[1])]
            if self._wake_check_running:
                # keep everything said while the wake phrase is being verified — it is the start
                # of the command and becomes the recording's seed if the phrase is confirmed
                self._post_check_audio.append(f)
                self._post_check_samples += len(f)
                while self._post_check_samples > SAMPLE_RATE * 20:
                    self._post_check_samples -= len(self._post_check_audio.pop(0))
            if self._wake_seg is not None and registry.transcript_wake_ready:
                for e in self._wake_seg.feed(f):
                    if e.kind == "speech_start":
                        actions.append(("speech", True))
                    else:
                        actions.append(("speech", False))
                        if e.audio is not None and len(e.audio) >= SAMPLE_RATE * 0.35:
                            actions.append(("wake_segment", e.audio))
                        self._since_wake_seg.clear()
                        self._since_wake_samples = 0
                if not self._wake_seg.in_speech:
                    self._since_wake_seg.append(f)
                    self._since_wake_samples += len(f)
                    while self._since_wake_samples > SAMPLE_RATE * 6:
                        self._since_wake_samples -= len(self._since_wake_seg.popleft())
        elif mode == "record":
            if self._record_seed is not None:
                f = np.concatenate([self._record_seed, f])
                self._record_seed = None
            actions += self._feed_record(f)
        return actions

    def _feed_record(self, f: np.ndarray) -> list[tuple]:
        actions: list[tuple] = []
        if self._cmd_seg is None:
            return actions
        self._record_samples += len(f)
        for e in self._cmd_seg.feed(f):
            if e.kind == "speech_start":
                self._record_speech_seen = True
                actions.append(("speech", True))
            else:
                actions.append(("speech", False))
                actions.append(("record_end", e.audio, "silence"))
                return actions
        elapsed = self._record_samples / SAMPLE_RATE
        no_speech_limit = ((self._record_followup_limit or settings.voice_followup_seconds) if self._record_followup
                           else settings.command_no_speech_timeout_seconds)
        if not self._record_speech_seen and not self._cmd_seg.in_speech and elapsed > no_speech_limit:
            actions.append(("record_end", None, "no_speech"))
        elif elapsed > settings.command_max_seconds:
            actions.append(("record_end", self._cmd_seg.force_end(), "max_length"))
        return actions

    async def _apply(self, action: tuple) -> None:
        kind = action[0]
        if kind == "speech":
            await self.send(ev("vad.speech", active=action[1]))
        elif kind == "wake":
            await self._on_wake(engine=action[1], phrase=action[2], score=action[3])
        elif kind == "wake_segment":
            if not self._wake_check_running:
                self._wake_check_running = True
                self._post_check_audio, self._post_check_samples = [], 0
                self._spawn(self._check_wake_segment(action[1]))
        elif kind == "record_end":
            self._finish(action[1], action[2])

    async def _on_wake(self, engine: str, phrase: str, score: float, seed: list[np.ndarray] | None = None) -> None:
        if self.mode != "listen":
            return
        await self.send(ev("wake.detected", engine=engine, phrase=phrase, score=round(score, 3)))
        await self._begin_recording(manual=False, seed=seed)

    async def _manual_record_start(self) -> None:
        if self.mode != "listen":
            if self.mode == "idle":
                await self.send(ev("error", code="not_ready", message="Agent is not listening yet.", recoverable=True))
            return
        await self._begin_recording(manual=True)

    async def _begin_recording(self, manual: bool, seed: list[np.ndarray] | None = None,
                               followup: bool = False) -> None:
        self._cmd_seg = SpeechSegmenter(
            threshold=settings.vad_threshold, neg_threshold=settings.vad_neg_threshold,
            min_speech_ms=settings.vad_min_speech_ms, silence_ms=settings.command_silence_ms,
            pad_ms=settings.speech_pad_ms, max_segment_s=settings.command_max_seconds)
        self._record_samples = 0
        self._record_speech_seen = False
        self._record_manual = manual
        self._record_followup = followup
        self._record_followup_limit, self._followup_limit = (self._followup_limit if followup else None), None
        self._utterance_id = uuid.uuid4().hex[:12]
        self.mode = "record"
        await self.send(ev("recording.started", utterance_id=self._utterance_id, manual=manual, followup=followup))
        await self.set_state(AgentState.RECORDING, "Listening for your reply… (no wake word needed)" if followup
                             else "Listening to your instruction… pause when done.")
        # audio spoken while the wake phrase was being verified (or the inline command itself);
        # consumed by the audio loop before the next live chunk, keeping processing serialised
        self._record_seed = np.concatenate(seed) if seed else None

    async def _check_wake_segment(self, audio: np.ndarray) -> None:
        """Local Whisper keyword spotting for the configured wake phrase."""
        self._wake_check_running = True
        try:
            head = audio[: int(SAMPLE_RATE * 2.5)]
            res = await asyncio.to_thread(wake_transcriber.transcribe, head, fast=True, initial_prompt="")
            m = match_wake_phrase(res.text)
            if not m or self.mode != "listen":
                return
            # "Hey Wizard, capture this…" in one breath: the command already started inside this
            # segment, so keep it and continue recording until the normal end-of-command silence.
            inline = len(audio) > len(head) + SAMPLE_RATE * 0.5 or len(m.remainder.split()) >= 2
            seed = [audio] if inline else []
            seed += list(self._post_check_audio)  # everything spoken while we verified the phrase
            self._post_check_audio, self._post_check_samples = [], 0
            await self._on_wake("transcript", m.phrase, m.ratio, seed=seed)
        except TranscriptionError:
            pass
        except Exception:
            logger.exception("wake check failed")
        finally:
            self._wake_check_running = False

    def _finish(self, audio: np.ndarray | None, reason: str) -> None:
        if self.mode != "record":
            return
        self.mode = "busy"
        uid = self._utterance_id
        self._job = self._spawn(self._run_job(self._after_recording(audio, reason, uid)))

    async def _after_recording(self, audio: np.ndarray | None, reason: str, uid: str) -> None:
        duration = 0.0 if audio is None else len(audio) / SAMPLE_RATE
        followup = self._record_followup
        self._record_followup = False
        await self.send(ev("recording.ended", utterance_id=uid, duration=round(duration, 2),
                           reason="no_speech" if (audio is None or duration < 0.4) else reason))
        if audio is None or duration < 0.4:
            if followup:  # user didn't answer the follow-up question: just go back to waiting
                await self._back_to_listening()
                return
            raise AgentError("no_speech", "I didn't hear an instruction. Try again or use “Record command”.")
        await self._transcribe_and_handle(audio, uid)

    async def _transcribe(self, audio: np.ndarray):
        """Groq Whisper (fast, accurate) with automatic fallback to local faster-whisper."""
        if groq_stt_enabled():
            await self.set_state(AgentState.TRANSCRIBING, f"Transcribing with Groq {settings.groq_stt_model}…")
            try:
                return await asyncio.to_thread(groq_transcriber.transcribe, audio), "groq"
            except TranscriptionError as exc:
                logger.warning("Groq STT failed, falling back to local Whisper: %s", exc)
                await self.send(ev("notice", level="warning",
                                   message="Groq transcription failed — using local Whisper instead."))
        await self.set_state(AgentState.TRANSCRIBING, "Transcribing locally with faster-whisper…")
        return await asyncio.to_thread(transcriber.transcribe, audio), "local"

    async def _transcribe_and_handle(self, audio: np.ndarray, uid: str) -> None:
        try:
            res, provider = await self._transcribe(audio)
        except TranscriptionError as exc:
            raise AgentError("transcription_failed", str(exc)) from exc
        text = res.text.strip()
        m = match_wake_phrase(text)  # wake phrase may be included (inline commands / repeated phrase)
        if m:
            text = m.remainder
        text = mask_profanity(text)  # mis-recognised slurs must never reach reports/titles
        full_text = text
        text, trimmed = focus_command(text)  # drop background conversation picked up by the mic
        await self.send(ev("transcription.result", utterance_id=uid, text=text, language=res.language,
                           duration=round(res.duration, 2), processing_seconds=round(res.processing_seconds, 2),
                           provider=provider, full_text=full_text if trimmed else None))
        if trimmed:
            await self.send(ev("notice", level="info",
                               message="Ignored background speech — kept only the part that sounded like an instruction."))
        if len(text) < 2:
            raise AgentError("empty_transcription", "Couldn't understand the instruction. Please repeat it "
                             "or type it in the command box.")
        await self._handle_text(text, uid, audio, "voice")

    # ------------------------------------------------------------------ spoken replies
    async def _say(self, text: str, expects_reply: bool = False, force_listen: bool = False) -> None:
        """Speak a short reply (Groq TTS, or the browser's voice as fallback). If it asks a
        question, the agent listens for the answer right after playback — no wake word needed."""
        audio_id = None
        try:
            audio_id = await asyncio.wait_for(asyncio.to_thread(synthesize, text), timeout=8)
        except (asyncio.TimeoutError, Exception) as exc:
            logger.debug("TTS skipped: %s", exc)
        self._followup_pending = expects_reply
        self._followup_force = expects_reply and force_listen
        if not force_listen:
            self._followup_limit = None  # only the share greeting gets the longer answer window
        await self.send(ev("agent.say", text=text, expects_reply=expects_reply,
                           audio_url=f"/api/tts/{audio_id}" if audio_id else None))

    def _say_soon(self, text: str, expects_reply: bool = False) -> None:
        self._spawn(self._say(text, expects_reply))

    # ------------------------------------------------------------------ command execution
    async def _run_job(self, coro) -> None:
        try:
            await coro
        except asyncio.CancelledError:
            raise
        except AgentError as exc:
            await self._fail(exc)
        except Exception as exc:
            logger.exception("agent job failed")
            await self._fail(AgentError("internal_error", f"Unexpected error: {exc}"))

    async def _fail(self, err: AgentError) -> None:
        await self.send(ev("error", code=err.code, message=err.message, recoverable=err.recoverable))
        self.mode = "busy"
        await self.set_state(AgentState.ERROR, err.message)
        spoken = _SPOKEN_ERRORS.get(err.code, "Sorry, something went wrong. Please try again.")
        if spoken:
            self._say_soon(spoken)
        self._spawn(self._delayed_listen(3.0, AgentState.ERROR))

    async def _handle_text(self, text: str, uid: str, audio: np.ndarray | None, source: str) -> None:
        cmd = parse_command(mask_profanity(text), settings.wake_phrases)
        await self.send(ev("command.parsed", utterance_id=uid, command=cmd.model_dump(mode="json")))
        await self._execute(cmd, uid, audio, source)

    async def _execute(self, cmd: ParsedCommand, uid: str, audio: np.ndarray | None, source: str) -> None:
        if cmd.intent == Intent.UNKNOWN:
            await self.send(ev("notice", level="warning", message=f"Not sure what to do with “{cmd.raw_text}”."))
            await self._back_to_listening()
            await self._say("Sorry, I didn't get that. You can say something like: circle the login button, "
                            "it should be green.", expects_reply=True)
            return
        if cmd.intent == Intent.DISMISS:
            await self._back_to_listening()
            await self._say("Okay, I won't save it. It stays as a draft: say save it later, or discard to delete it."
                            if self.draft_id else "Okay.")
            return
        if cmd.intent == Intent.CANCEL:
            if self.draft_id:
                rid = self.draft_id
                await asyncio.to_thread(self._delete_draft, rid)
                self.draft_id = None
                await self.send(ev("draft.discarded", report_id=rid))
                await self.send(ev("report.status", report_id=rid, status="discarded"))
                await self.send(ev("notice", level="info", message="Draft discarded."))
                self._say_soon("Okay, I discarded the draft.")
            await self._back_to_listening()
            return
        if cmd.intent == Intent.SAVE_REPORT:
            if not self.draft_id:
                raise AgentError("no_draft", "There is no draft report to save yet.")
            await self.set_state(AgentState.SAVING_REPORT, "Saving report…")
            await self.send(ev("report.save_requested", report_id=self.draft_id))
            self._arm_save_timeout()
            return

        if cmd.redo:
            await self._redo_marks(cmd, uid)
            return

        if cmd.needs_vision:
            self._say_soon(f"Okay, looking for the {cmd.target}." if cmd.target else "Okay, let me take a look.")

        # annotate on the existing draft unless the user asked for a new capture
        if self.draft_id and cmd.needs_vision and not cmd.requires_capture:
            await self._annotate_existing(cmd, uid)
            return

        shot = await self._request_screenshot(uid)
        vision: VisionResult | None = None
        if cmd.needs_vision:
            vision = await self._analyze(shot, cmd)
        await self.set_state(AgentState.ANNOTATING, "Rendering annotated screenshot…")
        report = await asyncio.to_thread(self._create_draft, shot, cmd, vision, source,
                                         audio if settings.retain_audio else None)
        self.draft_id = report["id"]
        await self.send(ev("draft.ready", report=report, appended=False, analysis=_analysis_payload(vision)))
        await self._back_to_listening()
        await self._say(*_draft_reply(cmd, vision))

    async def _annotate_existing(self, cmd: ParsedCommand, uid: str) -> None:
        rid = self.draft_id
        info = await asyncio.to_thread(self._load_draft_image, rid)
        if info is None:
            self.draft_id = None
            raise AgentError("draft_missing", "The current draft no longer exists; capture the screen again.")
        png, w, h = info
        shot = Screenshot(ProcessedImage(png_bytes=png, width=w, height=h, source_mime="image/png"), None)
        vision = await self._analyze(shot, cmd)
        await self.set_state(AgentState.ANNOTATING, "Adding annotation to the current screenshot…")
        report = await asyncio.to_thread(self._append_to_draft, rid, vision, cmd)
        await self.send(ev("draft.ready", report=report, appended=True, analysis=_analysis_payload(vision)))
        await self._back_to_listening()
        await self._say(*_draft_reply(cmd, vision))

    async def _redo_marks(self, cmd: ParsedCommand, uid: str) -> None:
        """Re-locate the marks already on the draft ("redo the circles, they're in the wrong place")."""
        info = await asyncio.to_thread(self._load_draft_marks, self.draft_id) if self.draft_id else None
        if not info or not info[3]:
            await self._back_to_listening()
            await self._say("There are no marks to redo yet. Tell me what to circle, for example: "
                            "circle the save button.", expects_reply=True)
            return
        png, w, h, marks = info
        names = [m.element for m in marks]
        self._say_soon("Okay, I'll re-check the marks.")
        shot = Screenshot(ProcessedImage(png_bytes=png, width=w, height=h, source_mime="image/png"), None)
        listing = "; ".join(names)
        relocate = ParsedCommand(
            intent=Intent.ANNOTATE_ELEMENT, target=listing, annotation_type=marks[0].shape, shape_explicit=True,
            redo=True, raw_text=(f"Precisely locate each of these elements again, one entry per element, using exactly "
                                 f"these names: {listing}. The previous boxes were inaccurate. ({cmd.raw_text})"))
        vision = await self._analyze(shot, relocate)
        found = vision.elements or vision.candidates
        if not found:
            # cloud vision unavailable / nothing found: still tighten the existing marks locally
            from intelligence.refine import refine_elements

            found = await asyncio.to_thread(refine_elements, marks, png)
        await self.set_state(AgentState.ANNOTATING, "Moving the marks onto the right elements…")
        report, moved = await asyncio.to_thread(self._relocate_in_draft, self.draft_id, found, cmd.raw_text)
        await self.send(ev("draft.ready", report=report, appended=False, analysis=_analysis_payload(vision)))
        await self._back_to_listening()
        if moved:
            await self._say(f"Done. I moved {moved} {'mark' if moved == 1 else 'marks'} onto the right "
                            "places. Should I save the report?", expects_reply=True)
        else:
            await self._say("The marks were already on those elements. If one is still wrong, tell me which "
                            "element you mean, or adjust it on the screenshot.", expects_reply=True)

    async def _request_screenshot(self, uid: str) -> Screenshot:
        if not self.screen_sharing:
            raise AgentError("screen_not_shared", "Screen sharing is not active. Click “Share tab” and pick "
                             "the browser tab you want to report on.")
        await self.set_state(AgentState.CAPTURING_SCREEN, "Capturing the shared tab…")
        request_id = uuid.uuid4().hex
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending_shots[request_id] = fut
        try:
            await self.send(ev("screenshot.request", request_id=request_id, utterance_id=uid,
                               timeout_seconds=SCREENSHOT_TIMEOUT_S))
            shot = await asyncio.wait_for(fut, timeout=SCREENSHOT_TIMEOUT_S)
            # the frame is already grabbed: the on-page overlay can now play its capture animation
            await self.send(ev("screenshot.captured", request_id=request_id, utterance_id=uid,
                               width=shot.image.width, height=shot.image.height))
            return shot
        except asyncio.TimeoutError as exc:
            raise AgentError("screenshot_timeout", "The browser did not deliver a screenshot in time.") from exc
        finally:
            self._pending_shots.pop(request_id, None)

    def resolve_screenshot(self, request_id: str, image: ProcessedImage, cursor: CursorHint | None) -> bool:
        fut = self._pending_shots.get(request_id)
        if fut is None or fut.done():
            return False
        fut.set_result(Screenshot(image, cursor))
        return True

    async def _analyze(self, shot: Screenshot, cmd: ParsedCommand) -> VisionResult:
        primary_cloud = settings.vision_provider == "gemini"
        label = "Gemini" if primary_cloud and self.cloud_consent else "local OCR" if not primary_cloud else "vision"
        await self.set_state(AgentState.ANALYZING_SCREEN, f"Identifying “{cmd.target or 'the element'}” with {label}…")
        t0 = time.perf_counter()
        req = VisionRequest(image_bytes=shot.image.png_bytes, mime_type="image/png", width=shot.image.width,
                            height=shot.image.height, transcript=cmd.raw_text, command=cmd, cursor=shot.cursor)
        result = await locate_elements(req, cloud_consent=self.cloud_consent)
        logger.info("vision %s/%s -> %s (%d elements, %d candidates) in %.1fs", result.provider, result.model,
                    result.status.value, len(result.elements), len(result.candidates), time.perf_counter() - t0)
        return result

    # ------------------------------------------------------------------ DB helpers (thread)
    def _create_draft(self, shot: Screenshot, cmd: ParsedCommand, vision: VisionResult | None, source: str,
                      audio: np.ndarray | None) -> dict:
        with SessionLocal() as db:
            report = manager.create_draft(db, png_bytes=shot.image.png_bytes, width=shot.image.width,
                                          height=shot.image.height, transcript=cmd.raw_text, command=cmd,
                                          vision=vision, source=source, audio=audio)
            return manager.to_out(report).model_dump(mode="json")

    def _append_to_draft(self, rid: str, vision: VisionResult, cmd: ParsedCommand) -> dict:
        with SessionLocal() as db:
            report = manager.get_report(db, rid)
            if report is None:
                raise AgentError("draft_missing", "The current draft no longer exists.")
            report = manager.add_elements(db, report, vision.elements, cmd.raw_text, cmd, vision.title)
            return manager.to_out(report).model_dump(mode="json")

    def _load_draft_marks(self, rid: str) -> tuple[bytes, int, int, list[VisionElement]] | None:
        with SessionLocal() as db:
            r = manager.get_report(db, rid)
            if r is None or r.status != "draft":
                return None
            marks = [VisionElement(element=a.element_name or "UI element",
                                   bbox=BBox(x1=a.x1, y1=a.y1, x2=a.x2, y2=a.y2),
                                   shape=AnnotationType(a.annotation_type), comment=a.comment or "",
                                   confidence=a.confidence or 0.0, source=a.source)
                     for a in r.annotations if a.source == "ai"]
            return get_storage().read_bytes(r.original_image_path), r.image_width, r.image_height, marks

    def _relocate_in_draft(self, rid: str, elements: list[VisionElement], transcript: str) -> tuple[dict, int]:
        with SessionLocal() as db:
            report = manager.get_report(db, rid)
            if report is None:
                raise AgentError("draft_missing", "The current draft no longer exists.")
            report, moved = manager.relocate_elements(db, report, elements, transcript)
            return manager.to_out(report).model_dump(mode="json"), moved

    def _load_draft_image(self, rid: str) -> tuple[bytes, int, int] | None:
        with SessionLocal() as db:
            r = manager.get_report(db, rid)
            if r is None or r.status != "draft":
                return None
            return get_storage().read_bytes(r.original_image_path), r.image_width, r.image_height

    def _delete_draft(self, rid: str) -> None:
        with SessionLocal() as db:
            r = manager.get_report(db, rid)
            if r is not None and r.status == "draft":
                manager.delete_report(db, r)


_SPOKEN_ERRORS = {
    "no_speech": "I didn't hear anything. Say hey wizard when you're ready.",
    "transcription_failed": "Sorry, I couldn't make that out. Could you say it again?",
    "empty_transcription": "Sorry, I couldn't make that out. Could you say it again?",
    "screen_not_shared": "Please share the browser tab you want me to look at first.",
    "screen_share_ended": "Screen sharing stopped. Please share the tab again.",
    "screenshot_timeout": "I couldn't grab the screen in time. Please try again.",
    "screenshot_unavailable": "I couldn't grab the screen. Please check the shared tab.",
    "no_draft": "There's nothing to save yet. Capture the screen first.",
    "save_failed": "Saving the report failed.",
    "invalid_event": "",
}

_SHAPE_VERBS = {"circle": "circled", "rectangle": "boxed", "arrow": "pointed to", "callout": "added a note on",
                "highlight": "highlighted", "marker": "marked"}


def _draft_reply(cmd: ParsedCommand, vision: VisionResult | None) -> tuple[str, bool]:
    """What the agent says after a draft is created/updated: (text, expects_reply)."""
    if vision is None:
        return "Screenshot captured. What should I mark on it?", True
    target = cmd.target or "element"
    if vision.status == VisionStatus.SUCCESS and vision.elements:
        names = [e.element.split(" (")[0] for e in vision.elements]
        what = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        verb = _SHAPE_VERBS.get(vision.elements[0].shape.value, "marked")
        note = " and added your comment" if vision.elements[0].comment else ""
        return f"Done. I {verb} the {what}{note}. Should I save the report, or is there anything else?", True
    if vision.status == VisionStatus.AMBIGUOUS:
        return (f"I found a few possible matches for the {target}. Pick the right one on the screenshot, "
                "or describe it a bit more."), True
    if vision.status in (VisionStatus.NOT_FOUND, VisionStatus.INVALID_COORDINATES):
        return (f"I couldn't find the {target} on the screen. You can mark it on the screenshot, "
                "or describe it differently."), True
    if vision.status == VisionStatus.SKIPPED:
        return ("I captured the screen, but cloud vision is turned off, so please mark the element "
                "on the screenshot."), False
    return "I captured the screen, but the vision service failed. Please mark the element yourself.", False


def _analysis_payload(vision: VisionResult | None) -> dict | None:
    if vision is None:
        return None
    hint = ""
    if vision.status != VisionStatus.SUCCESS:
        hint = " Draw a box on the screenshot to mark the element manually."
    return {
        "status": vision.status.value,
        "message": (vision.message + hint).strip(),
        "elements": [e.model_dump(mode="json") for e in vision.elements],
        "candidates": [e.model_dump(mode="json") for e in vision.candidates],
        "provider": vision.provider,
        "model": vision.model,
    }
