import io

import cv2
import pytest
from PIL import Image

from app.services.images import sanitize_image
from app.services.pdf_generator import build_incident_pdf, defang
from app.services.qr_decoder import classify_payload, decode_qr
from app.utils.errors import AppError

MB = 1024 * 1024


def qr_jpeg(payload: str, exif: bool = True) -> bytes:
    img = cv2.QRCodeEncoder.create().encode(payload)
    img = cv2.copyMakeBorder(cv2.resize(img, None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST), 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=255)
    pil = Image.fromarray(img)
    buf = io.BytesIO()
    e = Image.Exif()
    e[0x010F] = "TestCam"
    pil.save(buf, format="JPEG", exif=e.tobytes() if exif else b"")
    return buf.getvalue()


def test_metadata_removed_and_qr_decoded():
    png, info = sanitize_image(qr_jpeg("upi://pay?pa=someone@ybl&am=4999&cu=INR"), 5 * MB, 25_000_000)
    assert info["metadataRemoved"] is True
    assert not Image.open(io.BytesIO(png)).info.get("exif")
    out = decode_qr(png)
    assert out["status"] == "decoded"
    p = out["payloads"][0]
    assert p["type"] == "upi_payment" and p["upi"]["payeeHandleProvider"] == "ybl"
    assert "someone" not in str(p)  # payee local part not retained


def test_no_qr_found():
    buf = io.BytesIO()
    Image.new("RGB", (200, 200), "white").save(buf, format="PNG")
    png, _ = sanitize_image(buf.getvalue(), 5 * MB, 25_000_000)
    assert decode_qr(png)["status"] == "no_qr_found"


@pytest.mark.parametrize("data,code", [
    (b"GIF89a" + b"0" * 100, "UNSUPPORTED_FILE_TYPE"),
    (b"\x89PNG\r\n\x1a\n" + b"junk" * 50, "MALFORMED_IMAGE"),
    (b"%PDF-1.7 fake", "UNSUPPORTED_FILE_TYPE"),
])
def test_rejects_bad_files(data, code):
    with pytest.raises(AppError) as e:
        sanitize_image(data, 5 * MB, 25_000_000)
    assert e.value.code == code


def test_rejects_oversize_and_pixel_bombs():
    with pytest.raises(AppError) as e:
        sanitize_image(b"\xff\xd8\xff" + b"0" * (5 * MB + 1), 5 * MB, 25_000_000)
    assert e.value.code == "FILE_TOO_LARGE"
    buf = io.BytesIO()
    Image.new("1", (6000, 6000)).save(buf, format="PNG")  # tiny file, 36 MP
    with pytest.raises(AppError) as e:
        sanitize_image(buf.getvalue(), 5 * MB, 25_000_000)
    assert e.value.code == "IMAGE_TOO_LARGE"


def test_payload_classification():
    assert classify_payload("https://x.test")["type"] == "url"
    assert classify_payload("WIFI:S:net;T:WPA;P:secret;;") == {"type": "wifi_config", "raw": None}


def test_pdf_defangs_and_is_generated():
    assert defang("visit https://evil-site.test/login") == "visit hxxps://evil-site[.]test/login"
    incident = {"_id": "inc123456789", "createdAt": 1797595246051, "status": "open",
                "timeline": [{"at": 1797595246051, "description": "Clicked https://evil-site.test and paid"}, {"at": 1797595247051, "description": "बैंक को कॉल किया"}],
                "plan": {"translated": True, "immediateActions": [{"text": "x", "textEn": "Call your bank"}], "recoveryChecklist": []}}
    report = {"generatedAt": 1797595246051, "status": "partial", "risk": {"band": "HIGH", "score": 70, "coverage": 0.6, "policyVersion": "1.0"},
              "classification": {"summary": "s", "language": "en"}, "findings": [{"indicatorType": "advance_fee", "severity": 0.7, "excerpt": "pay at https://evil-site.test", "verification": "observed"}],
              "reputation": {"sources": []}, "relatedPatterns": [], "limitations": ["l1"]}
    pdf = build_incident_pdf(incident, report)
    assert pdf.startswith(b"%PDF") and b"/URI" not in pdf  # no hyperlinks
