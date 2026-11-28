"""Optional password protection for a deployed Wizard (ACCESS_PASSWORD).

When ACCESS_PASSWORD is empty (local use), everything stays open as before. When it is set, every
/api and /ws request needs either:

* the ``wizard_access`` cookie, set by POST /api/auth/login (the app's login page), sent
  automatically by the browser when the app and backend share one address; or
* the access token that login also returns, as an ``X-Wizard-Token`` header or ``?token=``: the app
  uses it when it runs on another site than the backend (e.g. Vercel + Hugging Face), where browsers
  don't send cookies; or
* the password itself as ``?key=`` or an ``X-Wizard-Key`` header (the Wizard pen extension uses
  ``/ws/status?key=…``, since an extension can't log in through a page).

/api/health and /api/auth/* stay open so the login page and health checks work.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Receive, Scope, Send

from config import settings

COOKIE = "wizard_access"
COOKIE_DAYS = 30
OPEN_PATHS = {"/api/health", "/api/auth/login", "/api/auth/logout", "/api/auth/status"}


def _password() -> str | None:
    p = settings.access_password
    value = p.get_secret_value() if p else ""
    return value or None


def _token(password: str) -> str:
    """The cookie value: an HMAC of the password (the password itself never goes in a cookie)."""
    return hmac.new(password.encode("utf-8"), b"wizard-access-v1", hashlib.sha256).hexdigest()


def _same(a: str, b: str) -> bool:
    # compare fixed-length digests so neither the content nor the length leaks through timing
    return hmac.compare_digest(_token(a), _token(b))


def is_authorized(conn: HTTPConnection) -> bool:
    password = _password()
    if not password:
        return True
    expected = _token(password)
    for token in (conn.cookies.get(COOKIE), conn.headers.get("x-wizard-token"), conn.query_params.get("token")):
        if token and hmac.compare_digest(token, expected):
            return True
    key = conn.headers.get("x-wizard-key") or conn.query_params.get("key")
    return bool(key) and _same(key, password)


class AccessGuard:
    """ASGI middleware: guards HTTP and WebSocket routes under /api and /ws."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket") or not _password():
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        guarded = path.startswith("/api/") or path.startswith("/ws/")
        if (not guarded or path in OPEN_PATHS
                or (scope["type"] == "http" and scope.get("method") == "OPTIONS")):  # CORS preflight
            return await self.app(scope, receive, send)
        if is_authorized(HTTPConnection(scope)):
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 4401})  # before accept: the handshake is refused
            return
        await JSONResponse({"detail": "Login required"}, status_code=401)(scope, receive, send)


router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    password: str


@router.get("/status")
def auth_status(request: Request):
    return {"required": bool(_password()), "authenticated": is_authorized(request)}


@router.post("/login")
async def login(body: LoginIn, request: Request):
    password = _password()
    if not password:
        return {"ok": True}
    if not _same(body.password, password):
        await asyncio.sleep(1.0)  # slows down password guessing
        return JSONResponse({"detail": "Wrong password"}, status_code=401)
    # the token, for an app on another site (no cookies there); the cookie, for one shared address
    resp = JSONResponse({"ok": True, "token": _token(password)})
    resp.set_cookie(
        COOKIE, _token(password), max_age=COOKIE_DAYS * 86400, path="/",
        httponly=True, samesite="lax", secure=request.url.scheme == "https",
    )
    return resp


@router.post("/logout")
def logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/")
    return resp
