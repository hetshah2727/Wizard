"""Streaming Silero VAD (ONNX, CPU).

We run the Silero VAD network that ships with faster-whisper through
onnxruntime directly. That avoids a PyTorch dependency while still giving
frame-level (32 ms) speech probabilities suitable for real-time end-of-speech
detection.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
FRAME_SAMPLES = 512  # 32 ms at 16 kHz (fixed by the Silero model)
CONTEXT_SAMPLES = 64


def _model_path() -> Path:
    import faster_whisper

    path = Path(faster_whisper.__file__).parent / "assets" / "silero_vad_v6.onnx"
    if not path.is_file():
        raise RuntimeError(f"Silero VAD model not found at {path}")
    return path


class _SharedSession:
    """One ONNX session shared across connections (state lives per stream)."""

    _lock = threading.Lock()
    _session = None

    @classmethod
    def get(cls):
        with cls._lock:
            if cls._session is None:
                import onnxruntime

                opts = onnxruntime.SessionOptions()
                opts.inter_op_num_threads = 1
                opts.intra_op_num_threads = 1
                opts.log_severity_level = 3
                cls._session = onnxruntime.InferenceSession(
                    str(_model_path()), providers=["CPUExecutionProvider"], sess_options=opts
                )
                logger.info("Silero VAD loaded")
            return cls._session


def load_vad() -> None:
    _SharedSession.get()


class SileroVAD:
    """Stateful per-stream VAD returning a speech probability per 512-sample frame."""

    def __init__(self) -> None:
        self.session = _SharedSession.get()
        self.reset()

    def reset(self) -> None:
        self._h = np.zeros((1, 1, 128), dtype=np.float32)
        self._c = np.zeros((1, 1, 128), dtype=np.float32)
        self._context = np.zeros((1, CONTEXT_SAMPLES), dtype=np.float32)

    def __call__(self, frame: np.ndarray) -> float:
        """frame: float32 mono, exactly FRAME_SAMPLES long, range [-1, 1]."""
        if frame.shape[0] != FRAME_SAMPLES:
            raise ValueError("VAD frame must be 512 samples")
        x = np.concatenate([self._context, frame.reshape(1, -1).astype(np.float32)], axis=1)
        out, self._h, self._c = self.session.run(None, {"input": x, "h": self._h, "c": self._c})
        self._context = x[:, -CONTEXT_SAMPLES:]
        return float(np.asarray(out).reshape(-1)[0])


@dataclass
class SegmenterEvent:
    kind: str  # "speech_start" | "speech_end"
    audio: np.ndarray | None = None  # full segment for speech_end (float32)


@dataclass
class SpeechSegmenter:
    """Turns VAD probabilities into speech segments with hysteresis.

    * speech starts once probability >= threshold for ``min_speech_ms``
    * speech ends after ``silence_ms`` below ``neg_threshold``
    * ``pad_ms`` of audio before the start is included (pre-roll)
    """

    threshold: float = 0.5
    neg_threshold: float = 0.35
    min_speech_ms: int = 160
    silence_ms: int = 1000
    pad_ms: int = 300
    max_segment_s: float = 20.0

    vad: SileroVAD = field(default_factory=SileroVAD)
    in_speech: bool = False
    _pending: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.float32))
    _preroll: list[np.ndarray] = field(default_factory=list)
    _segment: list[np.ndarray] = field(default_factory=list)
    _speech_frames: int = 0
    _silence_frames: int = 0
    last_prob: float = 0.0

    @property
    def _frame_ms(self) -> float:
        return FRAME_SAMPLES * 1000 / SAMPLE_RATE

    def reset(self) -> None:
        self.vad.reset()
        self.in_speech = False
        self._pending = np.zeros(0, dtype=np.float32)
        self._preroll.clear()
        self._segment.clear()
        self._speech_frames = 0
        self._silence_frames = 0

    def segment_seconds(self) -> float:
        return sum(len(s) for s in self._segment) / SAMPLE_RATE

    def force_end(self) -> np.ndarray | None:
        """Close the current segment immediately (e.g. user pressed stop)."""
        if not self._segment:
            self.reset()
            return None
        audio = np.concatenate(self._segment)
        self.reset()
        return audio

    def feed(self, samples: np.ndarray) -> list[SegmenterEvent]:
        events: list[SegmenterEvent] = []
        self._pending = np.concatenate([self._pending, samples.astype(np.float32)])
        pad_frames = max(1, int(self.pad_ms / self._frame_ms))
        min_speech = max(1, int(self.min_speech_ms / self._frame_ms))
        silence_needed = max(1, int(self.silence_ms / self._frame_ms))

        while len(self._pending) >= FRAME_SAMPLES:
            frame = self._pending[:FRAME_SAMPLES]
            self._pending = self._pending[FRAME_SAMPLES:]
            prob = self.vad(frame)
            self.last_prob = prob

            if not self.in_speech:
                self._preroll.append(frame)
                if len(self._preroll) > pad_frames + min_speech:
                    self._preroll.pop(0)
                self._speech_frames = self._speech_frames + 1 if prob >= self.threshold else 0
                if self._speech_frames >= min_speech:
                    self.in_speech = True
                    self._silence_frames = 0
                    self._segment = list(self._preroll)
                    self._preroll.clear()
                    events.append(SegmenterEvent("speech_start"))
            else:
                self._segment.append(frame)
                if prob < self.neg_threshold:
                    self._silence_frames += 1
                else:
                    self._silence_frames = 0
                too_long = self.segment_seconds() >= self.max_segment_s
                if self._silence_frames >= silence_needed or too_long:
                    # trim most of the trailing silence, keep a little padding
                    keep_tail = max(0, self._silence_frames - pad_frames)
                    seg = self._segment[: len(self._segment) - keep_tail] if keep_tail else self._segment
                    audio = np.concatenate(seg) if seg else np.zeros(0, dtype=np.float32)
                    self.in_speech = False
                    self._segment = []
                    self._speech_frames = 0
                    self._silence_frames = 0
                    events.append(SegmenterEvent("speech_end", audio=audio))
        return events
