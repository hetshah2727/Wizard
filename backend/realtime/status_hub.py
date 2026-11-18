"""Read-only broadcast of agent status for the on-page overlay (browser extension).

The extension shows an agent logo docked on the side of the page being
captured. It subscribes to /ws/status and receives a small subset of agent
events (state, wake/speech activity, transcript) — never audio. For a new
draft it gets the report's image URLs (not the image bytes) plus the annotation
boxes, so its chat panel can show the annotated screenshot.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from config import settings

logger = logging.getLogger(__name__)
router = APIRouter()

EXPECTED_EXTENSION_VERSION = "1.8.0"

FORWARDED = {
    "agent.state", "wake.detected", "vad.speech", "recording.started", "recording.ended",
    "transcription.result", "command.parsed", "screenshot.request", "screenshot.captured", "draft.ready", "error",
    "agent.say", "report.status",
}


def _ver(v: str) -> tuple[int, ...]:
    out = []
    for part in v.split(".")[:3]:
        digits = "".join(c for c in part if c.isdigit())
        out.append(int(digits) if digits else 0)
    return tuple(out)


class StatusHub:
    def __init__(self) -> None:
        self._subs: set[WebSocket] = set()
        self._versions: dict[int, str] = {}
        self._last: dict = {"type": "agent.stopped"}
        self._active_sessions = 0

    def _slim(self, event: dict) -> dict | None:
        t = event.get("type")
        if t not in FORWARDED:
            return None
        if t == "draft.ready":  # a slim view of the report: enough for the chat's screenshot message
            r = event.get("report", {})
            anns = r.get("annotations", [])
            return {"type": t, "annotations": len(anns), "title": r.get("title", ""),
                    "analysis_status": (event.get("analysis") or {}).get("status"),
                    "appended": bool(event.get("appended")),
                    "report_id": r.get("id"), "transcription": r.get("transcription", ""),
                    "width": r.get("image_width"), "height": r.get("image_height"),
                    "original_url": r.get("original_url", ""), "annotated_url": r.get("annotated_url", ""),
                    "marks": [{k: a.get(k) for k in ("x1", "y1", "x2", "y2", "annotation_type", "color",
                                                       "comment", "element_name")} for a in anns[:12]]}
        if t == "command.parsed":  # what the overlay shows while the AI inspects the screenshot
            c = event.get("command") or {}
            return {"type": t, "target": c.get("target"), "requested_change": c.get("requested_change"),
                    "comment": c.get("comment"), "requires_capture": c.get("requires_capture")}
        if t == "transcription.result":
            return {"type": t, "text": event.get("text", "")}
        if t == "agent.say":
            return {"type": t, "text": event.get("text", "")}
        return dict(event)

    async def publish(self, event: dict) -> None:
        slim = self._slim(event)
        if slim is None:
            return
        slim["ts"] = time.time()
        if slim["type"] == "agent.state":
            self._last = slim
        await self._broadcast(slim)

    async def session_opened(self) -> None:
        self._active_sessions += 1

    async def session_closed(self) -> None:
        self._active_sessions = max(0, self._active_sessions - 1)
        if self._active_sessions == 0:
            self._last = {"type": "agent.stopped", "ts": time.time()}
            await self._broadcast(self._last)

    async def _broadcast(self, payload: dict) -> None:
        if not self._subs:
            return
        text = json.dumps(payload, default=str)
        dead = []
        for ws in list(self._subs):
            try:
                await asyncio.wait_for(ws.send_text(text), timeout=2)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.unsubscribe(ws)

    def info(self) -> dict:
        versions = sorted(set(self._versions.values()))
        old = [v for v in versions if _ver(v) < _ver(EXPECTED_EXTENSION_VERSION)]
        return {"connected": len(self._subs), "versions": versions, "expected_version": EXPECTED_EXTENSION_VERSION,
                "outdated": bool(old), "outdated_versions": old}

    async def subscribe(self, ws: WebSocket) -> None:
        self._subs.add(ws)
        self._versions[id(ws)] = ws.query_params.get("v") or "1.0.0"
        await ws.send_text(json.dumps(self._last, default=str))

    def unsubscribe(self, ws: WebSocket) -> None:
        self._subs.discard(ws)
        self._versions.pop(id(ws), None)


hub = StatusHub()


def _origin_allowed(origin: str | None) -> bool:
    if not origin:
        return True  # non-browser clients
    return origin in settings.cors_origin_list or origin.startswith(("chrome-extension://", "moz-extension://"))


@router.websocket("/ws/status")
async def status_ws(ws: WebSocket) -> None:
    if not _origin_allowed(ws.headers.get("origin")):
        await ws.close(code=1008, reason="Origin not allowed")
        return
    await ws.accept()
    await hub.subscribe(ws)
    try:
        while True:  # keep-alive pings from the extension; content is ignored
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.unsubscribe(ws)


@router.get("/api/overlay")
def overlay_status():
    """Is the on-page assistant (browser extension) connected, and is it up to date?"""
    return hub.info()
