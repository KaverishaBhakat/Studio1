import pytest

from app.services.redaction import PrivacyGateway, luhn_valid, verhoeff_valid

g = PrivacyGateway()


@pytest.mark.parametrize("text,entity,secret", [
    ("Your OTP is 123456. Do not share.", "OTP", "123456"),
    ("482913 is your OTP for login", "OTP", "482913"),
    ("आपका ओटीपी ४५६७८९ है", "OTP", "४५६७८९"),
    ("আপনার ওটিপি ৯৮৭৬৫৪ কাউকে বলবেন না", "OTP", "৯৮৭৬৫৪"),
    ("password: Hunter2024!", "PASSWORD", "Hunter2024!"),
    ("Card 4111 1111 1111 1111 exp 12/29", "CARD_NUMBER", "4111 1111 1111 1111"),
    ("cvv 123", "CARD_CVV", "123"),
    ("Aadhaar 2345 6789 0124", "AADHAAR", "2345 6789 0124"),
    ("PAN ABCPE1234F", "PAN", "ABCPE1234F"),
    ("a/c no 123456789012", "BANK_ACCOUNT", "123456789012"),
    ("key AIzaSyA1234567890abcdefghijklmnopqrstuv", "API_KEY", "AIzaSyA1234567890abcdefghijklmnopqrstuv"),
    ("token ghp_abcdefghijklmnopqrstuvwxyz0123456789AB", "ACCESS_TOKEN", "ghp_abcdefghijklmnopqrstuvwxyz0123456789AB"),
    ("https://x.test/login?token=abcd1234&id=7", "URL_SECRET", "abcd1234"),
    ("call +91 98765 43210", "PHONE", "98765 43210"),
])
def test_detects_and_removes(text, entity, secret):
    r = g.redact(text)
    assert entity in r.detected_types
    assert secret not in r.redacted_text
    # Original values never appear in the result metadata.
    assert secret not in str(r.entities)


def test_upi_and_email_keep_only_provider_and_domain():
    r = g.redact("Pay to hr.tcs@ybl or mail recruiter@tcs-careers.test")
    assert "[UPI_ID_REDACTED]@ybl" in r.redacted_text
    assert "[EMAIL_REDACTED]@tcs-careers.test" in r.redacted_text
    assert "hr.tcs" not in r.redacted_text and "recruiter@" not in r.redacted_text


def test_checksums_reduce_false_positives():
    assert verhoeff_valid("234567890124")
    assert not verhoeff_valid("234567890123")
    assert luhn_valid("4111111111111111") and not luhn_valid("4111111111111112")
    r = g.redact("Order 1234 5678 9012 3456 shipped")  # fails Luhn -> not a card
    assert "CARD_NUMBER" not in r.detected_types


def test_indic_text_not_mangled_by_english_ner():
    r = g.redact("आपका ओटीपी ४५६७८९ है, किसी से साझा न करें")
    assert "किसी से साझा न करें" in r.redacted_text


def test_residual_leaks_empty_after_redaction():
    text = "OTP 445566, card 4111 1111 1111 1111, PAN ABCPE1234F"
    assert g.residual_leaks(g.redact(text).redacted_text) == []


def test_custom_engine_fallback_without_presidio():
    plain = PrivacyGateway(use_presidio=False)
    assert plain.engine == "custom"
    r = plain.redact("Your OTP is 123456")
    assert "123456" not in r.redacted_text
    assert any("NER" in l for l in r.limitations)
