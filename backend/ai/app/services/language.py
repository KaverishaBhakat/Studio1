"""Deterministic script-based language detection for English, Hindi and Bengali."""
from __future__ import annotations

import re

_HINGLISH = re.compile(r"(?i)\b(aapka|apka|aap|kripya|turant|jaldi|paise|paisa|bhejo|bhejiye|karein|kare|nahi|hai|hoga|khata|band|lottery jeeta)\b")


def detect_language(text: str) -> dict:
    deva = sum(1 for c in text if "\u0900" <= c <= "\u097f")
    beng = sum(1 for c in text if "\u0980" <= c <= "\u09ff")
    latin = sum(1 for c in text if c.isascii() and c.isalpha())
    total = deva + beng + latin
    if total == 0:
        return {"language": "und", "script": "none", "confidence": 0.0, "mixed": False}
    shares = {"hi": deva / total, "bn": beng / total, "en": latin / total}
    lang = max(shares, key=lambda k: shares[k])
    script = {"hi": "Deva", "bn": "Beng", "en": "Latn"}[lang]
    mixed = sorted(shares.values())[-2] > 0.15
    result = {"language": lang, "script": script, "confidence": round(shares[lang], 2), "mixed": mixed}
    if lang == "en" and len(_HINGLISH.findall(text)) >= 2:
        # Romanized Hindi: investigate with Hindi lexicon too, keep English script.
        result.update({"language": "hi", "script": "Latn", "romanized": True})
    return result


def guidance_language(detected: str, preferred: str | None) -> str:
    for lang in (preferred, detected):
        if lang in {"en", "hi", "bn"}:
            return lang
    return "en"
