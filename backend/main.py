"""Voice-to-Visual Agent — FastAPI application entry point.

Run (from the backend folder):  uvicorn main:app --reload --port 8000
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from agent.runtime import registry
from auth import AccessGuard
from auth import router as auth_router
from config import settings
from database import SessionLocal, init_db
from intelligence.vision_provider import get_provider, provider_status
from realtime.agent_socket import public_config
from realtime.agent_socket import router as agent_router
from realtime.status_hub import router as status_router
from reports import manager
from reports.routes import router as reports_router
from ssh_tunnel import start_tunnel_if_configured, stop_tunnel

logging.basicConfig(level=settings.log_level.upper(), format="%(asctime)s %(levelname)-7s %(name)s: %(message)s")
logger = logging.getLogger("voice_visual")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    start_tunnel_if_configured()  # remote PostgreSQL over SSH, if configured
    init_db()
    with SessionLocal() as db:
        removed = manager.cleanup_stale_drafts(db)
        if removed:
            logger.info("Removed %d stale draft(s)", removed)
    status = provider_status()
    if not status["available"]:
        logger.warning("Vision provider '%s' unavailable: %s", status["provider"], status["reason"])
    load_task = asyncio.create_task(registry.load_all())
    yield
    load_task.cancel()
    stop_tunnel()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
# password check for /api and /ws when ACCESS_PASSWORD is set (added first, so CORS stays outermost)
app.add_middleware(AccessGuard)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,  # explicit list (never "*"), so credentials are safe to allow
    allow_credentials=True,  # the login cookie (ACCESS_PASSWORD) when app and backend are on different origins
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)
app.include_router(auth_router)
app.include_router(reports_router)
app.include_router(agent_router)
app.include_router(status_router)


@app.exception_handler(Exception)
async def _unhandled(_request: Request, exc: Exception):
    logger.exception("Unhandled error: %s", exc)
    return JSONResponse({"detail": "Internal server error"}, status_code=500)


@app.get("/api/health")
async def health(deep: bool = False):
    """Readiness of models and providers. ``deep=1`` also verifies the Gemini model exists."""
    body = {"status": "ok", "models": registry.snapshot(), "vision": provider_status()}
    if deep and settings.vision_provider == "gemini":
        provider = get_provider("gemini")
        ok, msg = await provider.verify_model()
        body["vision"]["model_check"] = {"ok": ok, "message": msg}
    return body


@app.get("/api/config")
def config():
    return public_config()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host=settings.host, port=settings.port, ws_max_size=1 << 20)
