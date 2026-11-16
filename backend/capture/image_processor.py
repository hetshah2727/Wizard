"""Validation and normalisation of screenshots received from the browser."""

from __future__ import annotations

import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from config import settings

_FORMAT_TO_MIME = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


class ImageValidationError(ValueError):
    pass


@dataclass
class ProcessedImage:
    png_bytes: bytes  # canonical, metadata-stripped PNG at ORIGINAL resolution
    width: int
    height: int
    source_mime: str


def process_screenshot(data: bytes, declared_mime: str | None = None) -> ProcessedImage:
    if not data:
        raise ImageValidationError("Empty image upload.")
    if len(data) > settings.max_image_bytes:
        raise ImageValidationError(
            f"Image is too large ({len(data) / 1e6:.1f} MB > {settings.max_image_bytes / 1e6:.0f} MB).")
    if declared_mime and declared_mime not in settings.allowed_image_type_list:
        raise ImageValidationError(f"Unsupported content type '{declared_mime}'.")

    Image.MAX_IMAGE_PIXELS = settings.max_image_pixels  # decompression-bomb guard
    try:
        with Image.open(io.BytesIO(data)) as probe:
            fmt = probe.format or ""
            probe.verify()  # structural check without full decode
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise ImageValidationError(f"File is not a valid image: {exc}") from exc

    mime = _FORMAT_TO_MIME.get(fmt)
    if mime is None or mime not in settings.allowed_image_type_list:
        raise ImageValidationError(f"Unsupported image format '{fmt or 'unknown'}'.")

    with Image.open(io.BytesIO(data)) as im:
        im.load()
        w, h = im.size
        if w < 16 or h < 16:
            raise ImageValidationError("Image dimensions are too small.")
        if w * h > settings.max_image_pixels:
            raise ImageValidationError("Image resolution exceeds the configured limit.")
        rgb = im.convert("RGB")  # drops alpha/EXIF/ICC payloads

    # Independent decode with OpenCV catches truncated files Pillow may tolerate.
    if cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED) is None:
        raise ImageValidationError("Image could not be decoded.")

    buf = io.BytesIO()
    rgb.save(buf, format="PNG", optimize=False, compress_level=6)
    return ProcessedImage(png_bytes=buf.getvalue(), width=w, height=h, source_mime=mime)
