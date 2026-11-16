import io
import os
import sys
import tempfile
from pathlib import Path

# isolated storage + DB for tests; must be set before importing app modules
_tmp = tempfile.mkdtemp(prefix="vva-test-")
os.environ["STORAGE_DIR"] = _tmp
os.environ["MODELS_DIR"] = str(Path(_tmp) / "models")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp, 'test.db').as_posix()}"
os.environ.setdefault("GEMINI_API_KEY", "test-key")
os.environ.setdefault("GEMINI_MODEL", "test-model")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402


@pytest.fixture
def login_png() -> bytes:
    im = Image.new("RGB", (1280, 800), "#f3f4f6")
    d = ImageDraw.Draw(im)
    d.rectangle((500, 500, 780, 560), fill="#2563eb")
    d.text((620, 520), "Login", fill="white")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()
