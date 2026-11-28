"""Short report titles, thumbnails zoomed onto the marks, and the old-extension check."""

import io

from PIL import Image, ImageDraw

from reports.manager import THUMB_SIZE, make_thumb, make_title


def test_title_prefers_the_vision_suggestion_and_stays_short():
    assert make_title(None, "anything", "new invoice button should be green") == "New invoice button should be green"
    long = ("The passenger said, I want this new invoice button to be in green color. Now the job is fixed. "
            "Actually even the literature people are panicking.")
    t = make_title(None, long)
    assert len(t) <= 71 and "job is fixed" not in t and t.endswith("…")
    assert make_title(None, "") == "Screen capture"


def _png(w=2000, h=1000):
    im = Image.new("RGB", (w, h), "white")
    ImageDraw.Draw(im).rectangle((1500, 700, 1700, 780), fill="red")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def test_thumbnail_zooms_onto_the_marked_area():
    im = Image.open(io.BytesIO(make_thumb(_png(), [(1500, 700, 1700, 780)])))
    assert im.size == THUMB_SIZE
    reds = sum(1 for r, g, b in im.getdata() if r > 200 and g < 80 and b < 80)
    assert reds / (im.width * im.height) > 0.08  # the mark fills a good part, not a speck


def test_thumbnail_without_marks_or_with_huge_marks():
    assert Image.open(io.BytesIO(make_thumb(_png(), []))).size == THUMB_SIZE
    assert Image.open(io.BytesIO(make_thumb(_png(), [(0, 0, 2000, 1000)]))).size == THUMB_SIZE


def test_overlay_status_flags_any_old_copy():
    from realtime.status_hub import EXPECTED_EXTENSION_VERSION, StatusHub

    hub = StatusHub()
    hub._versions = {1: "1.4.0", 2: EXPECTED_EXTENSION_VERSION}  # one browser updated, one not
    s = hub.info()
    assert s["outdated"] is True and s["outdated_versions"] == ["1.4.0"]
    hub._versions = {2: EXPECTED_EXTENSION_VERSION, 3: "10.0.0"}  # newer copies are fine (numeric, not text, compare)
    assert hub.info()["outdated"] is False
