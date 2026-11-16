"""Loads the local audio models once per process, in the background.

First start downloads the Whisper model (~150 MB for "base") and the
openWakeWord feature models; the API is usable immediately and reports model
readiness through /api/health and the WebSocket.
"""

from __future__ import annotations

import asyncio
import logging
import time

from config import settings

logger = logging.getLogger(__name__)


class ModelRegistry:
    def __init__(self) -> None:
        self.status: dict[str, dict] = {
            "vad": {"ready": False, "error": None},
            "whisper": {"ready": False, "error": None, "model": settings.whisper_model,
                        "compute_type": settings.whisper_compute_type},
            "openwakeword": {"ready": False, "error": None, "enabled": "openwakeword" in settings.wake_engine_list,
                             "models": settings.wake_model_list},
            "transcript_wake": {"ready": False, "enabled": "transcript" in settings.wake_engine_list,
                                "phrase": settings.wake_phrase},
        }
        self.ready_event = asyncio.Event()
        self.loading = False

    @property
    def speech_ready(self) -> bool:
        return self.status["vad"]["ready"] and self.status["whisper"]["ready"]

    @property
    def oww_ready(self) -> bool:
        return self.status["openwakeword"]["ready"]

    @property
    def transcript_wake_ready(self) -> bool:
        return self.status["transcript_wake"]["enabled"] and self.status["whisper"]["ready"]

    def _load_sync(self) -> None:
        from audio.transcription import transcriber, wake_transcriber
        from audio.vad import load_vad
        from audio.wake_word import load_openwakeword

        t0 = time.perf_counter()
        try:
            load_vad()
            self.status["vad"]["ready"] = True
        except Exception as exc:
            logger.exception("VAD load failed")
            self.status["vad"]["error"] = str(exc)

        if self.status["openwakeword"]["enabled"]:
            try:
                load_openwakeword()
                self.status["openwakeword"]["ready"] = True
            except Exception as exc:
                logger.exception("openWakeWord load failed")
                self.status["openwakeword"]["error"] = str(exc)

        try:
            transcriber.load()
            if self.status["transcript_wake"]["enabled"]:
                wake_transcriber.load()
            self.status["whisper"]["ready"] = True
            self.status["transcript_wake"]["ready"] = self.status["transcript_wake"]["enabled"]
        except Exception as exc:
            self.status["whisper"]["error"] = str(exc)
        logger.info("Model loading finished in %.1fs: %s", time.perf_counter() - t0,
                    {k: v.get("ready") for k, v in self.status.items()})

    async def load_all(self) -> None:
        if self.loading:
            return
        self.loading = True
        try:
            await asyncio.to_thread(self._load_sync)
        finally:
            self.loading = False
            self.ready_event.set()

    def snapshot(self) -> dict:
        return {"loading": self.loading, **{k: dict(v) for k, v in self.status.items()}}


registry = ModelRegistry()
