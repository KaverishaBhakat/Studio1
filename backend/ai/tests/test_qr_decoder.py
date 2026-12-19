"""QR decoding on realistic, degraded images (codes generated locally; no network)."""
from __future__ import annotations

import cv2
import numpy as np
import pytest
import zxingcpp

from app.services.qr_decoder import decode_qr

UPI = "upi://pay?pa=someone@okaxis&pn=Prize&am=4999&cu=INR&tn=refund"


def _code(text: str = UPI, module: int = 6) -> np.ndarray:
    img = np.array(zxingcpp.write_barcode(zxingcpp.BarcodeFormat.QRCode, text, 0, 0, 4), dtype=np.uint8)
    return cv2.resize(img, None, fx=module, fy=module, interpolation=cv2.INTER_NEAREST)


def _png(img: np.ndarray) -> bytes:
    return cv2.imencode(".png", img)[1].tobytes()


def _cases() -> dict[str, np.ndarray]:
    base = _code()
    h, w = base.shape
    canvas = np.full((2400, 1080), 245, np.uint8)
    canvas[1500:1680, 450:630] = cv2.resize(base, (180, 180), interpolation=cv2.INTER_AREA)
    ys, xs = np.where(base < 128)
    logo = base.copy()
    logo[h // 2 - h // 10:h // 2 + h // 10, w // 2 - w // 10:w // 2 + w // 10] = 200
    lc = cv2.GaussianBlur((base.astype(np.float32) * 0.35 + 120).astype(np.uint8), (5, 5), 1.2)
    lc = cv2.imdecode(cv2.imencode(".jpg", lc, [cv2.IMWRITE_JPEG_QUALITY, 40])[1], 0)
    return {
        "clean": base,
        "small_in_phone_screenshot": canvas,
        "no_quiet_zone": base[ys.min():ys.max() + 1, xs.min():xs.max() + 1],
        "low_contrast_jpeg": lc,
        "inverted_dark_mode": 255 - base,
        "centre_logo": logo,
        "rotated": cv2.warpAffine(base, cv2.getRotationMatrix2D((w / 2, h / 2), 17, 0.8), (w, h), borderValue=255),
    }


@pytest.mark.parametrize("name", list(_cases()))
def test_decodes_realistic_qr_images(name):
    res = decode_qr(_png(_cases()[name]))
    assert res["status"] == "decoded", name
    p = res["payloads"][0]
    assert p["type"] == "upi_payment" and p["upi"]["amount"] == "4999" and p["upi"]["payeeHandleProvider"] == "okaxis"


def test_url_payload_and_no_qr():
    assert decode_qr(_png(_code("https://example.com/pay")))["payloads"][0] == {"type": "url", "url": "https://example.com/pay", "raw": None}
    assert decode_qr(_png(np.full((400, 400), 255, np.uint8)))["status"] == "no_qr_found"
    assert decode_qr(b"not an image")["status"] == "undecodable"
