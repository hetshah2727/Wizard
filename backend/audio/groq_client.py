"""Groq speech APIs: Whisper speech-to-text and Orpheus text-to-speech.

Only the spoken *instruction* (after the local wake word) is sent to Groq —
the always-on microphone stream and wake-word detection stay local.
If Groq is unavailable the caller falls back to local faster-whisper (STT)
or the browser's built-in voice (TTS).
"""

from __future__ import annotations

import hashlib
import io
import logging
import threading
import time
import wave
from collections import OrderedDict

import httpx
import numpy as np

from audio.transcription import TranscriptionError, TranscriptionResult, preprocess
from config import settings

logger = logging.getLogger(__name__)

API = "https://api.groq.com/openai/v1"
SAMPLE_RATE = 16_000


class GroqError(Exception):
    pass


def _key() -> str:
    k = settings.groq_api_key.get_secret_value() if settings.groq_api_key else ""
    if not k:
        raise GroqError("Groq API key is not set (groq_api / GROQ_API_KEY in .env).")
    return k


def _to_wav(audio: np.ndarray) -> bytes:
    pcm = (np.clip(preprocess(audio), -1, 1) * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def _post(path: str, *, retries: int = 1, **kwargs) -> httpx.Response:
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            r = httpx.post(f"{API}{path}", headers={"Authorization": f"Bearer {_key()}"},
                           timeout=settings.groq_timeout_seconds, **kwargs)
        except httpx.HTTPError as exc:
            last = GroqError(f"Groq request failed: {exc}")
        else:
            if r.status_code < 400:
                return r
            try:
                msg = r.json().get("error", {}).get("message", r.text)
            except ValueError:
                msg = r.text
            last = GroqError(f"Groq {r.status_code}: {msg}")
            if r.status_code not in (429, 500, 502, 503, 504):
                break
        if attempt < retries:
            time.sleep(0.8 * (attempt + 1))
    raise last  # type: ignore[misc]


# ------------------------------------------------------------------ speech-to-text
class GroqTranscriber:
    model_name = property(lambda self: settings.groq_stt_model)

    def transcribe(self, audio: np.ndarray) -> TranscriptionResult:
        if audio.size < SAMPLE_RATE * 0.25:
            raise TranscriptionError("Audio too short to transcribe")
        lang = settings.whisper_language
        data = {"model": settings.groq_stt_model, "temperature": "0", "response_format": "verbose_json",
                "prompt": settings.whisper_initial_prompt[:800]}
        if lang and lang != "auto":
            data["language"] = lang
        t0 = time.perf_counter()
        try:
            r = _post("/audio/transcriptions", files={"file": ("command.wav", _to_wav(audio), "audio/wav")},
                      data=data)
        except GroqError as exc:
            raise TranscriptionError(str(exc)) from exc
        body = r.json()
        segs = body.get("segments") or []
        # same hallucination guard as the local model
        if segs:
            kept = [s for s in segs if not (s.get("no_speech_prob", 0) > 0.6 and s.get("avg_logprob", 0) < -0.8)]
            text = " ".join(s.get("text", "").strip() for s in kept).strip()
        else:
            text = (body.get("text") or "").strip()
        return TranscriptionResult(text=text, language=body.get("language") or (lang or ""),
                                   language_probability=1.0, duration=len(audio) / SAMPLE_RATE,
                                   processing_seconds=time.perf_counter() - t0)


groq_transcriber = GroqTranscriber()


def groq_stt_enabled() -> bool:
    return settings.stt_provider == "groq" and bool(settings.groq_api_key and settings.groq_api_key.get_secret_value())


# ------------------------------------------------------------------ text-to-speech
class _TTSCache:
    def __init__(self, size: int = 64) -> None:
        self._items: OrderedDict[str, bytes] = OrderedDict()
        self._size = size
        self._lock = threading.Lock()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            v = self._items.get(key)
            if v is not None:
                self._items.move_to_end(key)
            return v

    def put(self, key: str, value: bytes) -> None:
        with self._lock:
            self._items[key] = value
            self._items.move_to_end(key)
            while len(self._items) > self._size:
                self._items.popitem(last=False)


tts_cache = _TTSCache()
_tts_disabled_reason: str | None = None  # set after a non-retryable failure (e.g. terms not accepted)
_tts_disabled_at = 0.0


def tts_status() -> dict:
    return {"provider": settings.tts_provider, "model": settings.groq_tts_model, "voice": settings.groq_tts_voice,
            "available": settings.tts_provider == "groq" and bool(settings.groq_api_key) and not _tts_disabled_reason,
            "reason": _tts_disabled_reason or ""}


def synthesize(text: str) -> str | None:
    """Return a cache id for WAV audio of ``text`` (served at /api/tts/{id}), or None to let the
    browser speak it instead."""
    global _tts_disabled_reason, _tts_disabled_at
    if settings.tts_provider != "groq" or not settings.groq_api_key:
        return None
    if _tts_disabled_reason and time.time() - _tts_disabled_at < 300:  # re-check every 5 min
        return None
    key = hashlib.sha1(f"{settings.groq_tts_model}|{settings.groq_tts_voice}|{text}".encode()).hexdigest()[:20]
    if tts_cache.get(key) is not None:
        return key
    try:
        r = _post("/audio/speech", retries=0, json={
            "model": settings.groq_tts_model, "voice": settings.groq_tts_voice,
            "input": text[:1000], "response_format": "wav"})
    except GroqError as exc:
        if not _tts_disabled_reason:
            logger.warning("Groq TTS unavailable, using browser voice instead: %s", exc)
        _tts_disabled_reason, _tts_disabled_at = str(exc), time.time()
        return None
    _tts_disabled_reason = None
    tts_cache.put(key, r.content)
    return key
