"""Upload security for images: signature check, size and pixel limits, metadata removal."""
from __future__ import annotations

import io
import warnings

from PIL import Image

from app.utils.errors import AppError

_SIGNATURES = {
    b"\x89PNG\r\n\x1a\n": ("PNG", "image/png"),
    b"\xff\xd8\xff": ("JPEG", "image/jpeg"),
    b"RIFF": ("WEBP", "image/webp"),  # confirmed below via 'WEBP' at offset 8
}


def sniff(data: bytes) -> tuple[str, str]:
    for sig, kind in _SIGNATURES.items():
        if data.startswith(sig):
            if kind[0] == "WEBP" and data[8:12] != b"WEBP":
                break
            return kind
    raise AppError(415, "UNSUPPORTED_FILE_TYPE", "Only PNG, JPEG and WebP images are accepted")


def sanitize_image(data: bytes, max_bytes: int, max_pixels: int) -> tuple[bytes, dict]:
    """Returns (PNG bytes without metadata, info). Rejects oversized or malformed images."""
    if len(data) > max_bytes:
        raise AppError(413, "FILE_TOO_LARGE", f"Maximum upload size is {max_bytes // (1024 * 1024)} MB")
    fmt, _mime = sniff(data)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as probe:
                if probe.format != fmt:
                    raise AppError(415, "FILE_TYPE_MISMATCH")
                w, h = probe.size
                if w * h > max_pixels or w > 12000 or h > 12000:
                    raise AppError(413, "IMAGE_TOO_LARGE", "Image dimensions exceed the allowed pixel count")
                probe.verify()
            with Image.open(io.BytesIO(data)) as img:
                img.load()
                had_metadata = bool(img.info.get("exif") or img.info.get("icc_profile") or getattr(img, "text", None) or img.info.get("xmp"))
                frame = img.convert("RGB")
    except AppError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise AppError(413, "IMAGE_TOO_LARGE")
    except Exception:
        raise AppError(400, "MALFORMED_IMAGE")
    # Re-encoding from raw pixels drops EXIF (incl. GPS), XMP, ICC and text chunks.
    out = io.BytesIO()
    Image.frombytes("RGB", frame.size, frame.tobytes()).save(out, format="PNG", optimize=True)
    return out.getvalue(), {"originalFormat": fmt, "width": w, "height": h, "metadataRemoved": had_metadata, "bytes": len(out.getvalue())}
