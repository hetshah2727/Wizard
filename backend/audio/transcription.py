"""Local speech-to-text with faster-whisper (CTranslate2, INT8 on CPU)."""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass

import numpy as np
from scipy.signal import butter, sosfilt

from config import settings

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
_HIGHPASS = butter(4, 80, btype="highpass", fs=SAMPLE_RATE, output="sos")


@dataclass
class TranscriptionResult:
    text: str
    language: str
    language_probability: float
    duration: float
    processing_seconds: float


class TranscriptionError(Exception):
    pass


def preprocess(audio: np.ndarray) -> np.ndarray:
    """Remove DC/rumble and peak-normalise quiet microphones."""
    if audio.size == 0:
        return audio.astype(np.float32)
    x = sosfilt(_HIGHPASS, audio.astype(np.float64))
    peak = float(np.max(np.abs(x))) if x.size else 0.0
    if 1e-4 < peak < 0.5:
        x = x * (0.7 / peak)
    return np.clip(x, -1.0, 1.0).astype(np.float32)


class Transcriber:
    """Process-wide Whisper model. Calls are serialised (CPU bound anyway)."""

    def __init__(self, model_name: str | None = None) -> None:
        self.model_name = model_name or settings.whisper_model
        self._model = None
        self._lock = threading.Lock()
        self._load_lock = threading.Lock()
        self.error: str | None = None

    @property
    def ready(self) -> bool:
        return self._model is not None

    def load(self) -> None:
        with self._load_lock:
            if self._model is not None:
                return
            from faster_whisper import WhisperModel

            t0 = time.perf_counter()
            logger.info(
                "Loading faster-whisper model '%s' (%s, CPU)… first run downloads it.",
                self.model_name,
                settings.whisper_compute_type,
            )
            try:
                self._model = WhisperModel(
                    self.model_name,
                    device="cpu",
                    compute_type=settings.whisper_compute_type,
                    cpu_threads=settings.whisper_cpu_threads,
                    download_root=str(settings.models_dir / "whisper"),
                )
            except Exception as exc:  # surfaced through /api/health
                self.error = f"Failed to load Whisper model: {exc}"
                logger.exception(self.error)
                raise
            self.error = None
            logger.info("Whisper ready in %.1fs", time.perf_counter() - t0)

    def transcribe(
        self,
        audio: np.ndarray,
        *,
        fast: bool = False,
        language: str | None = None,
        initial_prompt: str | None = None,
    ) -> TranscriptionResult:
        """Transcribe 16 kHz float32 mono audio.

        ``fast`` is used for wake-phrase spotting: greedy decoding, English.
        """
        if self._model is None:
            self.load()
        if audio.size < SAMPLE_RATE * 0.25:
            raise TranscriptionError("Audio too short to transcribe")

        lang = language or settings.whisper_language
        lang = None if lang in ("", "auto") else lang
        t0 = time.perf_counter()
        with self._lock:
            try:
                segments, info = self._model.transcribe(
                    preprocess(audio),
                    language="en" if fast else lang,
                    task="transcribe" if fast else settings.whisper_task,
                    beam_size=1 if fast else settings.whisper_beam_size,
                    best_of=1 if fast else 3,
                    temperature=0.0 if fast else [0.0, 0.2, 0.4],
                    condition_on_previous_text=False,
                    vad_filter=False,  # Silero already segmented the audio
                    without_timestamps=True,
                    initial_prompt=initial_prompt if initial_prompt is not None else settings.whisper_initial_prompt,
                )
                # drop typical Whisper hallucinations on non-speech ("Thank you.", prompt echo)
                kept = [s for s in segments
                        if not (s.no_speech_prob > 0.6 and s.avg_logprob < -0.8) and s.compression_ratio < 2.6]
                text = " ".join(s.text.strip() for s in kept).strip()
            except Exception as exc:
                raise TranscriptionError(f"Transcription failed: {exc}") from exc
        return TranscriptionResult(
            text=text,
            language=info.language,
            language_probability=float(info.language_probability),
            duration=float(info.duration),
            processing_seconds=time.perf_counter() - t0,
        )


transcriber = Transcriber()  # commands: accuracy matters
# Wake-phrase spotting runs on every short speech segment while idle, so it uses a
# smaller/faster model (shares the instance if both settings name the same model).
wake_transcriber = (transcriber if settings.wake_whisper_model == settings.whisper_model
                    else Transcriber(settings.wake_whisper_model))
