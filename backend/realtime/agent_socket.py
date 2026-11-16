"""WebSocket endpoint (/ws/agent) + screenshot upload endpoint.

Screenshots are uploaded over HTTP (multipart) rather than base64 over the
socket: they can be several MB at full resolution. The upload is tied to the
WebSocket session and to the specific ``request_id`` the agent issued for a
voice instruction, so each screenshot is associated with the right command.
"""

from __future__ import annotations

import json
import logging
import uuid

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from agent.runtime import registry
from audio.groq_client import groq_stt_enabled, tts_cache, tts_status
from agent.session import AgentSession
from capture.image_processor import ImageValidationError, process_screenshot
from config import settings
from intelligence.schemas import CursorHint
from intelligence.vision_provider import provider_status
from realtime.events import client_event_adapter, ev
from realtime.status_hub import hub as status_hub
from reports.routes import read_upload

logger = logging.getLogger(__name__)
router = APIRouter()

_sessions: dict[str, AgentSession] = {}
MAX_AUDIO_FRAME_BYTES = 64 * 1024


def public_config() -> dict:
    return {
        "wake_phrase": settings.wake_phrase,
        "wake_engines": settings.wake_engine_list,
        "wake_models": settings.wake_model_list,
        "whisper_model": settings.whisper_model,
        "stt": {"provider": "groq" if groq_stt_enabled() else "local",
                "model": settings.groq_stt_model if groq_stt_enabled() else settings.whisper_model},
        "tts": tts_status(),
        "whisper_language": settings.whisper_language,
        "vision": provider_status(),
        "max_image_bytes": settings.max_image_bytes,
        "sample_rate": 16000,
        "retain_audio": settings.retain_audio,
    }


@router.websocket("/ws/agent")
async def agent_ws(ws: WebSocket) -> None:
    origin = ws.headers.get("origin")
    if origin and origin not in settings.cors_origin_list:
        await ws.close(code=1008, reason="Origin not allowed")
        return
    await ws.accept()
    session_id = uuid.uuid4().hex

    async def send(event: dict) -> None:
        await ws.send_text(json.dumps(event, default=str))
        await status_hub.publish(event)  # mirror status to the on-page overlay

    session = AgentSession(session_id, send)
    _sessions[session_id] = session
    await status_hub.session_opened()
    logger.info("agent session %s connected", session_id[:8])
    await session.send(ev("session.ready", session_id=session_id, config=public_config(),
                          models=registry.snapshot()))
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if (data := msg.get("bytes")) is not None:
                if len(data) <= MAX_AUDIO_FRAME_BYTES:
                    session.push_audio(data)
                continue
            text = msg.get("text")
            if not text:
                continue
            try:
                event = client_event_adapter.validate_json(text)
            except ValidationError as exc:
                await session.send(ev("error", code="invalid_event", recoverable=True,
                                      message=f"Invalid event: {exc.errors()[0].get('msg', 'schema error')}"))
                continue
            await session.handle_event(event)
    except WebSocketDisconnect:
        pass
    except RuntimeError as exc:  # receive after disconnect
        logger.debug("socket closed: %s", exc)
    finally:
        await session.close()
        _sessions.pop(session_id, None)
        await status_hub.session_closed()
        logger.info("agent session %s disconnected", session_id[:8])


@router.post("/api/agent/sessions/{session_id}/screenshots", status_code=202)
async def upload_screenshot(
    session_id: str,
    request_id: str = Form(..., max_length=64, pattern=r"^[a-f0-9]{32}$"),
    image: UploadFile = File(...),
    cursor_x: float | None = Form(None, ge=0),
    cursor_y: float | None = Form(None, ge=0),
):
    session = _sessions.get(session_id)
    if session is None:
        raise HTTPException(404, "Agent session not found (WebSocket disconnected?)")
    data = await read_upload(image)
    try:
        processed = process_screenshot(data, image.content_type)
    except ImageValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    cursor = CursorHint(x=cursor_x, y=cursor_y) if cursor_x is not None and cursor_y is not None else None
    if not session.resolve_screenshot(request_id, processed, cursor):
        raise HTTPException(409, "No pending screenshot request with this id (expired or already fulfilled)")
    return {"accepted": True, "width": processed.width, "height": processed.height}


@router.get("/api/tts/{audio_id}")
def get_tts(audio_id: str):
    """Spoken agent replies generated by Groq TTS (short-lived in-memory cache)."""
    if not audio_id.isalnum() or len(audio_id) > 40:
        raise HTTPException(404, "Not found")
    data = tts_cache.get(audio_id)
    if data is None:
        raise HTTPException(404, "Expired")
    return Response(data, media_type="audio/wav", headers={"Cache-Control": "private, max-age=3600"})
