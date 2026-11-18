"""Local refinement of AI boxes: snapping onto real UI edges and relocating via on-screen text."""

import io

import pytest
from PIL import Image, ImageDraw, ImageFont

from intelligence.command_parser import parse_command
from intelligence.refine import Word, detect_rects, find_anchor, iou, ocr_available, refine_box, refine_elements
from intelligence.schemas import BBox, VisionElement

W, H = 1600, 900
CARDS = {  # name -> (box, title)
    "Total Invoiced card": ((100, 200, 760, 420), "TOTAL INVOICED"),
    "Outstanding card": ((820, 200, 1480, 420), "OUTSTANDING"),
    "Paid card": ((100, 460, 760, 680), "PAID"),
    "Drafts card": ((820, 460, 1480, 680), "DRAFTS"),
}


def _font(size):
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                 "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default()


def _dashboard():
    im = Image.new("RGB", (W, H), (246, 248, 251))
    d = ImageDraw.Draw(im)
    words = []
    for box, title in CARDS.values():
        d.rounded_rectangle(box, radius=14, fill=(255, 255, 255), outline=(222, 226, 232), width=2)
        x, y = box[0] + 30, box[1] + 30
        d.text((x, y), title, fill=(70, 80, 90), font=_font(26))
        d.text((x, y + 70), "$40,416.00", fill=(20, 50, 90), font=_font(48))
        for i, part in enumerate(title.split()):  # synthetic OCR result: one Word per token
            px = x + i * 200
            words.append(Word(part.lower(), (px, y, px + 180, y + 28)))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return im, buf.getvalue(), words


@pytest.fixture(scope="module")
def dash():
    import cv2
    import numpy as np

    im, png, words = _dashboard()
    rects = detect_rects(cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR))
    return png, words, rects


def test_detects_the_cards(dash):
    _, _, rects = dash
    for box, _ in CARDS.values():
        assert max(iou(r, box) for r in rects) > 0.95


def test_misplaced_boxes_are_moved_onto_the_named_card(dash):
    # what the model returned in the field: every box shifted up/left onto the wrong area
    _, words, rects = dash
    for name, (box, _) in CARDS.items():
        bad = (box[0] // 4, box[1] // 2, box[0] // 4 + 300, box[1] // 2 + 160)
        fixed, how = refine_box(name, bad, rects, words, W, H)
        assert how == "relocated" and iou(fixed, box) > 0.95, name


def test_loose_boxes_snap_to_the_card_edges(dash):
    _, words, rects = dash
    for name, (box, _) in CARDS.items():
        loose = (box[0] - 25, box[1] + 15, box[2] + 20, box[3] - 10)
        fixed, how = refine_box(name, loose, rects, words, W, H)
        assert how == "snapped" and iou(fixed, box) > 0.97, name


def test_a_part_of_a_card_is_not_pulled_out_to_the_whole_card(dash):
    _, words, rects = dash
    amount = (130, 300, 420, 360)  # "$40,416.00" inside the Total Invoiced card
    fixed, how = refine_box("Total invoiced amount", amount, rects, words, W, H)
    assert iou(fixed, CARDS["Total Invoiced card"][0]) < 0.5
    assert iou(fixed, amount) > 0.8


def test_unknown_names_and_empty_screens_keep_the_ai_box(dash):
    _, words, rects = dash
    box = (300, 750, 500, 820)
    assert refine_box("Help widget", box, rects, words, W, H) == (box, "kept")
    assert refine_box("Paid card", box, [], [], W, H)[0] == box


def test_anchor_prefers_text_nearest_the_ai_box():
    words = [Word("invoices", (10, 10, 90, 30)), Word("invoices", (900, 500, 980, 520))]
    assert find_anchor("Invoices link", words, near=(880, 480, 1000, 540)) == (900, 500, 980, 520)
    assert find_anchor("Invoices link", words, near=(0, 0, 100, 40)) == (10, 10, 90, 30)
    assert find_anchor("card", words) is None  # only kind-words: nothing to anchor on


@pytest.mark.skipif(not ocr_available(), reason="tesseract not installed")
def test_refine_elements_end_to_end_with_real_ocr():
    _, png, _ = _dashboard()
    box = CARDS["Outstanding card"][0]
    bad = VisionElement(element="Outstanding card", bbox=BBox(x1=200, y1=60, x2=520, y2=180), confidence=0.9)
    (out,) = refine_elements([bad], png)
    assert iou((out.bbox.x1, out.bbox.y1, out.bbox.x2, out.bbox.y2), box) > 0.95


@pytest.mark.parametrize("text", [
    "Redo the circle because I don't think that you are circling it at a very, you know, very perfect places.",
    "the circles are in the wrong place", "fix the marks", "redraw the annotations please", "circle them again",
])
def test_redo_phrases(text):
    cmd = parse_command(text)
    assert cmd.redo and cmd.needs_vision


@pytest.mark.parametrize("text", ["circle the save button", "change the box colour to red",
                                  "capture the screen and redo the marks"])
def test_not_redo(text):
    assert not parse_command(text).redo


def test_relocate_elements_moves_marks_by_name_and_keeps_their_style():
    from database import SessionLocal, init_db
    from intelligence.schemas import AnnotationType, Intent, ParsedCommand, VisionResult, VisionStatus
    from reports import manager

    init_db()
    _, png, _ = _dashboard()
    bad = [VisionElement(element=n, bbox=BBox(x1=10 + i * 50, y1=10, x2=200 + i * 50, y2=120),
                         shape=AnnotationType.CIRCLE, comment="Needs a new layout.", confidence=0.9)
           for i, n in enumerate(CARDS)]
    cmd = ParsedCommand(intent=Intent.ANNOTATE_ELEMENT, target="cards", raw_text="circle the cards")
    with SessionLocal() as db:
        report = manager.create_draft(db, png_bytes=png, width=W, height=H, transcript="circle the cards",
                                      command=cmd, vision=VisionResult(status=VisionStatus.SUCCESS, elements=bad),
                                      source="test", audio=None)
        before = [(a.color, a.annotation_type, a.comment) for a in report.annotations]
        fresh = [VisionElement(element=n.lower(), bbox=BBox(x1=b[0], y1=b[1], x2=b[2], y2=b[3]))
                 for n, (b, _) in reversed(list(CARDS.items()))]  # different order + case
        report, moved = manager.relocate_elements(db, report, fresh, "redo the circles")
        assert moved == 4
        for a in report.annotations:
            assert (a.x1, a.y1, a.x2, a.y2) == CARDS[a.element_name][0]
        assert [(a.color, a.annotation_type, a.comment) for a in report.annotations] == before
        assert report.transcription.endswith("redo the circles")
