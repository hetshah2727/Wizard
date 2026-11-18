"""Explicit WebSocket event schemas for /ws/agent.

Text frames carry JSON events discriminated by ``type``. Binary frames carry
raw microphone audio: 16 kHz, mono, signed 16-bit little-endian PCM.
"""

from __future__ import annotations

from enum import Enum
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, Field, TypeAdapter


class AgentState(str, Enum):
    IDLE = "IDLE"
    WAITING_FOR_WAKE_WORD = "WAITING_FOR_WAKE_WORD"
    RECORDING = "RECORDING"
    TRANSCRIBING = "TRANSCRIBING"
    CAPTURING_SCREEN = "CAPTURING_SCREEN"
    ANALYZING_SCREEN = "ANALYZING_SCREEN"
    ANNOTATING = "ANNOTATING"
    AWAITING_CONFIRMATION = "AWAITING_CONFIRMATION"
    SAVING_REPORT = "SAVING_REPORT"
    COMPLETED = "COMPLETED"
    ERROR = "ERROR"


# ============================================================ client -> server
class _C(BaseModel):
    model_config = {"extra": "ignore"}


class SessionStart(_C):
    type: Literal["session.start"]
    cloud_consent: bool = False
    wake_word_enabled: bool = True
    screen_sharing: bool = False


class SessionUpdate(_C):
    type: Literal["session.update"]
    cloud_consent: bool | None = None
    wake_word_enabled: bool | None = None
    screen_sharing: bool | None = None


class RecordStart(_C):
    type: Literal["record.start"]


class RecordStop(_C):
    type: Literal["record.stop"]


class CommandText(_C):
    type: Literal["command.text"]
    text: str = Field(min_length=1, max_length=1000)


class CaptureManual(_C):
    type: Literal["capture.manual"]


class ScreenshotUnavailable(_C):
    type: Literal["screenshot.unavailable"]
    request_id: str = Field(max_length=64)
    reason: str = Field(default="", max_length=300)


class DraftAttach(_C):
    type: Literal["draft.attach"]
    report_id: str | None = Field(default=None, max_length=32)


class ReportSaving(_C):
    type: Literal["report.saving"]
    report_id: str = Field(max_length=32)


class ReportSaved(_C):
    type: Literal["report.saved"]
    report_id: str = Field(max_length=32)


class ReportSaveFailed(_C):
    type: Literal["report.save_failed"]
    report_id: str = Field(max_length=32)
    message: str = Field(default="", max_length=500)


class DraftDiscarded(_C):
    type: Literal["draft.discarded"]
    report_id: str = Field(max_length=32)


class AgentCancel(_C):
    type: Literal["agent.cancel"]


class Playback(_C):
    """Browser reports when the agent's spoken reply starts/stops playing."""
    type: Literal["playback"]
    playing: bool


class Ping(_C):
    type: Literal["ping"]
    t: float | None = None


ClientEvent = Annotated[
    Union[SessionStart, SessionUpdate, RecordStart, RecordStop, CommandText, CaptureManual,
          ScreenshotUnavailable, DraftAttach, ReportSaving, ReportSaved, ReportSaveFailed,
          DraftDiscarded, AgentCancel, Playback, Ping],
    Field(discriminator="type"),
]
client_event_adapter: TypeAdapter[ClientEvent] = TypeAdapter(ClientEvent)


# ============================================================ server -> client
def ev(type_: str, **payload: Any) -> dict:
    """Server events are plain dicts with a ``type`` and documented payload:

    session.ready          {session_id, config, models}
    models.status          {models}
    agent.state            {state, detail, listening, draft_id}
    wake.detected          {engine, phrase, score}
    vad.speech             {active}
    recording.started      {utterance_id, manual}
    recording.ended        {utterance_id, duration, reason}
    transcription.result   {utterance_id, text, language, duration, processing_seconds}
    command.parsed         {utterance_id, command}
    screenshot.request     {request_id, utterance_id, timeout_seconds}
    screenshot.captured    {request_id, utterance_id, width, height}   frame received (overlay plays capture animation)
    analysis.result        {request_id, status, message, elements, candidates, provider, model}
    draft.ready            {report, appended, analysis}
    draft.discarded        {report_id}
    report.status          {report_id, status}   saved / discarded (chat cards update their badge)
    report.save_requested  {report_id}
    agent.say              {text, audio_url, expects_reply}   spoken reply (audio_url=None => browser voice)
    notice                 {level, message}
    error                  {code, message, recoverable}
    pong                   {t}
    """
    return {"type": type_, **payload}
