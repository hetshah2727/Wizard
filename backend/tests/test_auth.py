"""ACCESS_PASSWORD: open by default; when set, /api and /ws need the login cookie or the key."""

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from starlette.websockets import WebSocketDisconnect

from config import settings

PASSWORD = "correct horse battery staple"


async def _noop():
    return None


@pytest.fixture
def client(monkeypatch):
    import main

    monkeypatch.setattr(main.registry, "load_all", _noop)  # no speech models in API tests
    with TestClient(main.app) as c:
        yield c


@pytest.fixture
def locked(monkeypatch):
    monkeypatch.setattr(settings, "access_password", SecretStr(PASSWORD))


def test_open_without_a_password(client):
    assert client.get("/api/auth/status").json() == {"required": False, "authenticated": True}
    assert client.get("/api/reports").status_code == 200


def test_everything_behind_the_password(client, locked):
    assert client.get("/api/health").status_code == 200  # stays open for health checks
    assert client.get("/api/auth/status").json() == {"required": True, "authenticated": False}
    assert client.get("/api/reports").status_code == 401
    assert client.get("/api/config").status_code == 401
    assert client.get("/api/reports/abc/original").status_code == 401  # report images too
    for path in ("/ws/agent", "/ws/status"):
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect(path):
                pass


def test_wrong_password_is_refused(client, locked):
    r = client.post("/api/auth/login", json={"password": "guess"})
    assert r.status_code == 401
    assert "wizard_access" not in r.cookies
    assert client.get("/api/reports").status_code == 401


def test_login_cookie_opens_the_app(client, locked):
    r = client.post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 200
    cookie = r.cookies.get("wizard_access")
    assert cookie and PASSWORD not in cookie  # the cookie is a token, never the password
    assert client.get("/api/reports").status_code == 200
    assert client.get("/api/auth/status").json()["authenticated"] is True
    with client.websocket_connect("/ws/status") as ws:
        assert ws.receive_json()["type"] == "agent.stopped"
    client.post("/api/auth/logout")
    client.cookies.clear()
    assert client.get("/api/reports").status_code == 401


def test_wizard_pen_key_opens_the_status_feed(client, locked):
    with client.websocket_connect(f"/ws/status?v=2.0.0&key={PASSWORD}") as ws:
        assert ws.receive_json()["type"] == "agent.stopped"
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/status?v=2.0.0&key=wrong"):
            pass
    assert client.get("/api/reports", headers={"X-Wizard-Key": PASSWORD}).status_code == 200


def test_token_works_across_sites(client, locked):
    """App on Vercel, backend on Hugging Face: no cookies cross sites, so the app sends the token."""
    token = client.post("/api/auth/login", json={"password": PASSWORD}).json()["token"]
    assert token and PASSWORD not in token
    client.cookies.clear()  # as if the browser didn't send the cookie
    assert client.get("/api/reports").status_code == 401
    assert client.get("/api/reports", headers={"X-Wizard-Token": token}).status_code == 200
    assert client.get(f"/api/reports?token={token}").status_code == 200  # <img src> and downloads
    with client.websocket_connect(f"/ws/agent?token={token}") as ws:
        assert ws  # the live session socket opens
    assert client.get("/api/reports", headers={"X-Wizard-Token": "not-the-token"}).status_code == 401


def test_screenshots_stored_in_the_database(monkeypatch):
    """STORAGE_BACKEND=database: files survive a host that wipes its disk (Hugging Face Space)."""
    from database import init_db
    from storage.db_storage import DatabaseStorage

    init_db()
    s = DatabaseStorage()
    s.save_bytes("reports/r_1/original.png", b"png-bytes")
    s.save_bytes("reports/r_1/annotated.png", b"v1")
    s.save_bytes("reports/r_1/annotated.png", b"v2")  # overwrite
    s.save_bytes("reports/r_10/original.png", b"other report")
    assert s.read_bytes("reports/r_1/annotated.png") == b"v2"
    assert s.exists("reports/r_1/original.png")
    s.delete_prefix("reports/r_1")
    assert not s.exists("reports/r_1/original.png")
    assert s.read_bytes("reports/r_10/original.png") == b"other report"  # r_1 must not match r_10
    s.delete("reports/r_10/original.png")
    try:
        s.read_bytes("reports/r_10/original.png")
        raise AssertionError("expected FileNotFoundError")
    except FileNotFoundError:
        pass


def test_neon_style_url_uses_psycopg(monkeypatch):
    monkeypatch.setattr(settings, "database_url", "postgresql://u:p@ep-x.neon.tech/neondb?sslmode=require")
    assert settings.resolved_database_url == "postgresql+psycopg://u:p@ep-x.neon.tech/neondb?sslmode=require"
    monkeypatch.setattr(settings, "database_url", "postgres://u:p@h/db")
    assert settings.resolved_database_url == "postgresql+psycopg://u:p@h/db"
