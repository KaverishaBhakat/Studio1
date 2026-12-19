"""Deterministic QR decoding (OpenCV) and payload classification. No network access."""
from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import cv2
import numpy as np


def decode_qr(png_bytes: bytes) -> dict:
    arr = np.frombuffer(png_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return {"status": "undecodable", "reason": "image_decode_failed", "payloads": []}
    detector = cv2.QRCodeDetector()
    payloads: list[str] = []
    try:
        ok, decoded, _pts, _ = detector.detectAndDecodeMulti(img)
        if ok:
            payloads = [d for d in decoded if d]
    except cv2.error:
        pass
    if not payloads:
        # Retry on a grayscale, upscaled copy for small or low-contrast codes.
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        if max(gray.shape) < 800:
            gray = cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
        data, _pts, _ = detector.detectAndDecode(gray)
        if data:
            payloads = [data]
    if not payloads:
        return {"status": "no_qr_found", "payloads": []}
    return {"status": "decoded", "payloads": [classify_payload(p) for p in payloads[:5]]}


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
