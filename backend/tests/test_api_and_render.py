import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from annotation.renderer import RenderAnnotation, render_annotations
from capture.image_processor import ImageValidationError, process_screenshot


@pytest.fixture(scope="module")
def client():
    import main

    main.registry.load_all = _noop  # don't load speech models in API tests
    with TestClient(main.app) as c:
        yield c


async def _noop():
    return None


def test_render_all_types_preserves_resolution_and_original(login_png):
    anns = [RenderAnnotation(500, 500, 780, 560, t, f"comment {t}", "Login button")
            for t in ("circle", "rectangle", "arrow", "callout", "highlight", "marker")]
    out = render_annotations(login_png, anns)
    im = Image.open(io.BytesIO(out))
    assert im.size == (1280, 800)
    assert out != login_png


def test_image_validation(login_png):
    p = process_screenshot(login_png, "image/png")
    assert (p.width, p.height) == (1280, 800)
    with pytest.raises(ImageValidationError):
        process_screenshot(b"<script>alert(1)</script>", "image/png")
    with pytest.raises(ImageValidationError):
        process_screenshot(login_png, "application/x-msdownload")


def test_report_crud_and_exports(client, login_png):
    anns = [{"element_name": "Login button", "x1": 500, "y1": 500, "x2": 780, "y2": 560,
             "annotation_type": "circle", "comment": "Should be green"}]
    r = client.post("/api/reports", data={"title": "Login colour", "annotations": json.dumps(anns),
                                          "status": "draft"},
                    files={"image": ("s.png", login_png, "image/png")})
    assert r.status_code == 201, r.text
    rep = r.json()
    rid = rep["id"]
    assert rep["status"] == "draft" and len(rep["annotations"]) == 1

    # edit: move + add annotation, out-of-bounds coordinates get clamped, then save
    anns[0]["x1"] = 400
    anns.append({"element_name": "Footer", "x1": 0, "y1": 700, "x2": 5000, "y2": 800,
                 "annotation_type": "highlight", "comment": ""})
    r = client.put(f"/api/reports/{rid}", json={"annotations": anns, "status": "saved"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "saved" and body["annotations"][1]["x2"] == 1280

    assert client.get("/api/reports").json()["total"] >= 1
    assert client.get("/api/reports/stats").json()["total_reports"] >= 1
    orig = client.get(f"/api/reports/{rid}/original?download=1")
    assert orig.status_code == 200 and "attachment" in orig.headers["content-disposition"]
    assert orig.content == process_screenshot(login_png).png_bytes  # original unchanged
    assert client.get(f"/api/reports/{rid}/annotated").headers["content-type"] == "image/png"
    exp = client.get(f"/api/reports/{rid}/export").json()
    assert exp["annotations"][0]["bbox"] == {"x1": 400, "y1": 500, "x2": 780, "y2": 560}

    assert client.delete(f"/api/reports/{rid}").status_code == 204
    assert client.get(f"/api/reports/{rid}").status_code == 404


def test_rejects_bad_inputs(client, login_png):
    assert client.get("/api/reports/../../etc").status_code == 404
    r = client.post("/api/reports", files={"image": ("x.png", b"not an image", "image/png")})
    assert r.status_code == 422
    r = client.post("/api/reports", data={"annotations": '[{"x1": 1}]'},
                    files={"image": ("s.png", login_png, "image/png")})
    assert r.status_code == 422
    r = client.post("/api/agent/sessions/nope/screenshots", data={"request_id": "a" * 32},
                    files={"image": ("s.png", login_png, "image/png")})
    assert r.status_code == 404


def test_websocket_events_and_validation(client):
    with client.websocket_connect("/ws/agent") as ws:
        ready = ws.receive_json()
        assert ready["type"] == "session.ready" and ready["session_id"]
        ws.send_text(json.dumps({"type": "bogus"}))
        assert ws.receive_json()["code"] == "invalid_event"
        ws.send_text(json.dumps({"type": "ping", "t": 1}))
        assert ws.receive_json() == {"type": "pong", "t": 1.0}
