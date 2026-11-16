"""Vision coordinate handling and Gemini response processing (SDK call stubbed)."""

import asyncio
import json

import pytest

from intelligence.command_parser import parse_command
from intelligence.gemini_provider import GeminiVisionProvider
from intelligence.schemas import AnnotationType, BBox, VisionRequest, VisionStatus
from intelligence.vision_provider import locate_elements, normalised_to_bbox, validate_bbox


def test_normalised_scaling_to_original_resolution():
    # [ymin, xmin, ymax, xmax] on 0-1000 grid -> pixels of a 1920x1080 image
    b = normalised_to_bbox([500, 250, 600, 400], 1920, 1080)
    assert (b.x1, b.y1, b.x2, b.y2) == (480, 540, 768, 648)


@pytest.mark.parametrize("box", [[0, 0, 0, 0], [600, 100, 500, 200], [10, 10, 2000, 20], [1, 2, 3], ["a", 1, 2, 3]])
def test_invalid_boxes_rejected(box):
    assert normalised_to_bbox(box, 1000, 1000) is None


def test_validate_rejects_whole_image_and_tiny_boxes():
    assert validate_bbox(BBox(x1=0, y1=0, x2=1000, y2=1000), 1000, 1000, "login button") is None
    assert validate_bbox(BBox(x1=10, y1=10, x2=11, y2=11), 1000, 1000, "icon") is None
    assert validate_bbox(BBox(x1=-5, y1=10, x2=50, y2=60), 1000, 1000, "icon").x1 == 0


def _request(png, text="circle the login button, it should be green"):
    return VisionRequest(image_bytes=png, width=1280, height=800, transcript=text,
                         command=parse_command(text))


def _provider_with(payload: dict) -> GeminiVisionProvider:
    p = GeminiVisionProvider()

    async def fake_call(image, mime, prompt):
        assert "login button" in prompt and mime.startswith("image/")
        return json.dumps(payload)

    p._call = fake_call  # type: ignore[method-assign]
    return p


def test_gemini_success(login_png):
    p = _provider_with({"status": "success", "message": "", "elements": [
        {"element": "Login button", "box_2d": [625, 390, 700, 610], "shape": "rectangle",
         "comment": "Make it green", "confidence": 0.93}]})
    r = asyncio.run(p.locate(_request(login_png)))
    assert r.status == VisionStatus.SUCCESS
    e = r.elements[0]
    assert (e.bbox.x1, e.bbox.y1, e.bbox.x2, e.bbox.y2) == (499, 500, 781, 560)
    assert e.shape == AnnotationType.CIRCLE  # user's explicit shape wins over model suggestion
    assert e.comment == "The login button should be green."  # deterministic comment preferred


def test_gemini_low_confidence_becomes_ambiguous(login_png):
    p = _provider_with({"status": "success", "message": "", "elements": [
        {"element": "Login?", "box_2d": [625, 390, 700, 610], "shape": "rectangle", "comment": "", "confidence": 0.3}]})
    r = asyncio.run(p.locate(_request(login_png)))
    assert r.status == VisionStatus.AMBIGUOUS and not r.elements and len(r.candidates) == 1


def test_gemini_not_found_and_invalid(login_png):
    p = _provider_with({"status": "not_found", "message": "No login button visible", "elements": []})
    assert asyncio.run(p.locate(_request(login_png))).status == VisionStatus.NOT_FOUND
    p = _provider_with({"status": "success", "message": "", "elements": [
        {"element": "x", "box_2d": [900, 900, 100, 100], "shape": "rectangle", "comment": "", "confidence": 0.9}]})
    r = asyncio.run(p.locate(_request(login_png)))
    assert r.status == VisionStatus.INVALID_COORDINATES and not r.elements


def test_no_consent_skips_cloud(login_png):
    r = asyncio.run(locate_elements(_request(login_png), cloud_consent=False))
    assert r.status == VisionStatus.SKIPPED
    assert "consent" in r.message.lower()


def test_gemini_falls_back_to_backup_model_when_overloaded(login_png, monkeypatch):
    from config import settings
    from intelligence.vision_provider import VisionProviderError

    monkeypatch.setattr(settings, "gemini_fallback_models", "backup-model")
    p = GeminiVisionProvider()
    calls = []

    async def fake_call(image, mime, prompt, model=None, retries=None):
        calls.append(model or p.model)
        if model is None:
            raise VisionProviderError("Gemini test-model is overloaded right now (503 UNAVAILABLE).", retryable=True)
        return json.dumps({"status": "success", "message": "", "elements": [
            {"element": "Login button", "box_2d": [625, 390, 700, 610], "shape": "rectangle",
             "comment": "", "confidence": 0.9}]})

    p._call = fake_call  # type: ignore[method-assign]
    r = asyncio.run(p.locate(_request(login_png)))
    assert r.status == VisionStatus.SUCCESS and r.model == "backup-model"
    assert calls == ["test-model", "backup-model"] and "backup model" in r.message


def test_focus_command_drops_background_chatter():
    from intelligence.command_parser import focus_command, mask_profanity
    text = ("Tell me the weather of Rodra as of now. Can you call back? I want to drink coffee. "
            "I want to drink coffee. Alright, so I want this dashboard color to be in a red color, not blue.")
    focused, trimmed = focus_command(text)
    assert trimmed and focused.startswith("Alright, so I want this dashboard")
    assert "f***" in mask_profanity("fuck") and "coffee" in mask_profanity("coffee")
