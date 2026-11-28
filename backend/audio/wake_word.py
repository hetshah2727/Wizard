"""Local wake-word detection.

Two complementary local engines are supported (configure WAKE_WORD_ENGINES):

``openwakeword``
    Neural wake-word models from openWakeWord running on 80 ms frames. Ships
    with pretrained phrases (hey_jarvis, alexa, hey_mycroft, ...). A custom
    "hey wizard" model trained with the openWakeWord training notebook can be
    used by pointing WAKE_WORD_MODELS to its .onnx file.

``transcript``
    Keyword spotting for the configured WAKE_PHRASE ("hey wizard"): short VAD
    speech segments are transcribed locally by faster-whisper and fuzzily
    matched. Requires no training and lets users say the wake phrase and the
    command in a single breath.

Audio never leaves the machine for either engine.
"""

from __future__ import annotations

import logging
import os
import re
import threading
from dataclasses import dataclass
from difflib import SequenceMatcher

import numpy as np

from config import settings

logger = logging.getLogger(__name__)

OWW_FRAME = 1280  # 80 ms @ 16 kHz


# --------------------------------------------------------------------------- openWakeWord
class _OWWAssets:
    _lock = threading.Lock()
    resolved_models: list[str] | None = None
    error: str | None = None

    @classmethod
    def ensure(cls) -> list[str]:
        """Download feature + pretrained models once; return model identifiers."""
        with cls._lock:
            if cls.resolved_models is not None:
                return cls.resolved_models
            import openwakeword
            from openwakeword.utils import download_models

            names, paths = [], []
            for m in settings.wake_model_list:
                if os.path.exists(m):
                    paths.append(m)
                elif m in openwakeword.MODELS:
                    names.append(m)
                else:
                    raise ValueError(
                        f"Unknown wake-word model '{m}'. Use one of {sorted(openwakeword.MODELS)} "
                        "or a path to a custom .onnx model."
                    )
            try:
                download_models(model_names=names)  # always fetches feature models too
            except Exception as exc:
                cls.error = f"openWakeWord model download failed: {exc}"
                raise
            cls.resolved_models = names + paths
            return cls.resolved_models


def load_openwakeword() -> None:
    models = _OWWAssets.ensure()
    OpenWakeWordDetector(models)  # warm-up: verifies onnx models load
    logger.info("openWakeWord ready with models: %s", models)


class OpenWakeWordDetector:
    def __init__(self, models: list[str] | None = None) -> None:
        from openwakeword.model import Model

        self.model = Model(
            wakeword_models=list(models or _OWWAssets.ensure()),
            inference_framework="onnx",
        )
        self._buf = np.zeros(0, dtype=np.int16)
        self.cooldown_frames = 0

    def reset(self) -> None:
        self.model.reset()
        self._buf = np.zeros(0, dtype=np.int16)
        self.cooldown_frames = int(1.5 * 16000 / OWW_FRAME)

    def feed(self, pcm16: np.ndarray) -> tuple[str, float] | None:
        """Feed int16 audio; returns (model_name, score) on detection."""
        self._buf = np.concatenate([self._buf, pcm16])
        hit = None
        while len(self._buf) >= OWW_FRAME:
            frame, self._buf = self._buf[:OWW_FRAME], self._buf[OWW_FRAME:]
            scores = self.model.predict(frame)
            if self.cooldown_frames > 0:
                self.cooldown_frames -= 1
                continue
            for name, score in scores.items():
                if score >= settings.wake_word_threshold and hit is None:
                    hit = (name, float(score))
        return hit


# --------------------------------------------------------------------------- transcript KWS
_WORD_RE = re.compile(r"[a-z0-9']+")

# Words people use to address the agent. When a wake phrase starts with one ("hey wizard"), what was
# heard must start with one too. Otherwise ordinary speech like "the wizard" or "this wizard step",
# which is fuzzily close to "hey wizard", would wake the agent; the name itself stays fuzzy.
_ADDRESS_WORDS = {"hey", "hay", "hei", "heh", "hi", "hiya", "heya", "hello", "ok", "okay", "oh"}


def _words(text: str) -> list[str]:
    return _WORD_RE.findall(text.lower())


@dataclass
class PhraseMatch:
    phrase: str
    ratio: float
    remainder: str  # text spoken after the wake phrase (possible inline command)


def match_wake_phrase(text: str, phrases: list[str] | None = None,
                      min_ratio: float | None = None) -> PhraseMatch | None:
    """Fuzzy-match the wake phrase within the first words of a transcript."""
    phrases = phrases or settings.wake_phrases
    min_ratio = settings.wake_transcript_min_ratio if min_ratio is None else min_ratio
    original_tokens = re.findall(r"\S+", text.strip())
    words = _words(text)
    if not words:
        return None
    best: PhraseMatch | None = None
    for phrase in phrases:
        pw = _words(phrase)
        n = len(pw)
        target = " ".join(pw)
        # only look near the start of the utterance (first 4 words) to avoid
        # triggering on the phrase being mentioned mid-conversation
        for start in range(0, min(4, max(1, len(words) - n + 1))):
            for size in (n, n + 1, max(1, n - 1)):
                cand = words[start:start + size]
                if not cand:
                    continue
                if n > 1 and pw[0] in _ADDRESS_WORDS and cand[0] not in _ADDRESS_WORDS:
                    continue
                ratio = SequenceMatcher(None, " ".join(cand), target).ratio()
                if ratio >= min_ratio and (best is None or ratio > best.ratio):
                    consumed = start + size
                    remainder = " ".join(original_tokens[consumed:]) if consumed < len(original_tokens) else ""
                    best = PhraseMatch(phrase=phrase, ratio=ratio, remainder=remainder.strip(" ,.!?"))
    return best
