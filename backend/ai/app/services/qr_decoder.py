"""Deterministic QR decoding and payload classification. No network access.

ZXing (zxing-cpp) is the primary decoder: it handles small codes inside screenshots, missing quiet
zones, inverted (dark-mode) codes, centre logos and rotation. OpenCV is kept as a fallback.
"""
from __future__ import annotations

import logging
from urllib.parse import parse_qs, urlsplit

import cv2
import numpy as np

try:
    import zxingcpp
except ImportError:  # pragma: no cover - optional at import time, required in requirements.txt
    zxingcpp = None

log = logging.getLogger("fraudx.qr")
MAX_SIDE = 2400


def _zxing(gray: np.ndarray) -> list[str]:
    if zxingcpp is None:
        return []
    fmt = zxingcpp.BarcodeFormat.QRCode
    out: list[str] = []
    for img in (gray, 255 - gray):  # 255 - gray: light-on-dark codes
        try:
            out = [b.text for b in zxingcpp.read_barcodes(img, formats=fmt, try_rotate=True, try_downscale=True) if b.text]
        except Exception as e:
            log.info("zxing decode failed: %s", type(e).__name__)
            out = []
        if out:
            break
    return out


def _opencv(img: np.ndarray, gray: np.ndarray) -> list[str]:
    payloads: list[str] = []
    detectors = [cv2.QRCodeDetector()] + ([cv2.QRCodeDetectorAruco()] if hasattr(cv2, "QRCodeDetectorAruco") else [])
    padded = cv2.copyMakeBorder(gray, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=255)  # restore a quiet zone
    candidates = [img, padded]
    if max(gray.shape) < 800:
        candidates.append(cv2.resize(padded, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST))
    for det in detectors:
        for c in candidates:
            try:
                ok, decoded, _pts, _ = det.detectAndDecodeMulti(c)
                payloads = [d for d in decoded if d] if ok else []
            except cv2.error:
                payloads = []
            if payloads:
                return payloads
    return payloads


def decode_qr(png_bytes: bytes) -> dict:
    arr = np.frombuffer(png_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return {"status": "undecodable", "reason": "image_decode_failed", "payloads": []}
    if max(img.shape[:2]) > MAX_SIDE:
        f = MAX_SIDE / max(img.shape[:2])
        img = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    payloads = _zxing(gray)
    decoder = "zxing"
    if not payloads:
        payloads, decoder = _opencv(img, gray), "opencv"
    payloads = list(dict.fromkeys(payloads))
    if not payloads:
        return {"status": "no_qr_found", "payloads": []}
    return {"status": "decoded", "decoder": decoder, "payloads": [classify_payload(p) for p in payloads[:5]]}


def classify_payload(payload: str) -> dict:
    p = payload.strip()
    low = p.lower()
    if low.startswith("upi://"):
        q = {k: v[0] for k, v in parse_qs(urlsplit(p).query).items()}
        handle = q.get("pa", "")
        return {
            "type": "upi_payment",
            "upi": {
                # Payee handle is masked; only the provider suffix is kept as evidence.
                "payeeHandleProvider": handle.split("@", 1)[1].lower() if "@" in handle else None,
                "payeeNamePresent": "pn" in q,
                "amount": q.get("am"),
                "currency": q.get("cu"),
                "note": (q.get("tn") or "")[:100] or None,
                "mode": "collect_or_pay",
            },
            "raw": None,
        }
    if low.startswith(("http://", "https://")):
        return {"type": "url", "url": p[:2048], "raw": None}
    if low.startswith("wifi:"):
        return {"type": "wifi_config", "raw": None}
    if low.startswith(("begin:vcard", "mecard:")):
        return {"type": "contact_card", "raw": None}
    if low.startswith(("tel:", "sms:", "smsto:", "mailto:")):
        return {"type": low.split(":", 1)[0], "raw": None}
    return {"type": "text", "raw": p[:500]}
