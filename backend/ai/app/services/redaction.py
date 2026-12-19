"""Privacy gateway: deterministic detection and redaction before any external AI call.

Recognizers are plain regex + checksum validators. They are registered into a
Microsoft Presidio AnalyzerEngine (which adds spaCy-based PERSON detection for
English), and run standalone if Presidio or its model is unavailable.

Original sensitive values are never returned, stored or logged: results carry
entity types and offsets only.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Callable

logger = logging.getLogger("fraudx.privacy")

# Devanagari and Bengali digits map 1:1 to ASCII, so offsets are preserved.
_DIGITS = {ord(c): str(i) for i, c in enumerate("०१२३४५६७८९")} | {ord(c): str(i) for i, c in enumerate("০১২৩৪৫৬৭৮৯")}


def normalize_digits(text: str) -> str:
    return text.translate(_DIGITS)


# ---------------------------------------------------------------- validators

_VERHOEFF_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
_VERHOEFF_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]


def verhoeff_valid(number: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(number)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[i % 8][int(ch)]]
    return c == 0


def luhn_valid(number: str) -> bool:
    total, alt = 0, False
    for ch in reversed(number):
        d = int(ch)
        if alt:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        alt = not alt
    return total % 10 == 0


def _digits(s: str) -> str:
    return re.sub(r"\D", "", s)


# ---------------------------------------------------------------- recognizers


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    entity: str
    score: float
    recognizer: str
    replacement: str


@dataclass(frozen=True)
class Recognizer:
    name: str
    entity: str
    pattern: re.Pattern[str]
    score: float
    group: int = 0
    validate: Callable[[re.Match[str]], bool] | None = None
    replace: Callable[[re.Match[str]], str] | None = None

    def find(self, text: str) -> list[Span]:
        out = []
        for m in self.pattern.finditer(text):
            if self.validate and not self.validate(m):
                continue
            s, e = m.span(self.group)
            if s < 0:
                continue
            repl = self.replace(m) if self.replace else f"[{self.entity}_REDACTED]"
            out.append(Span(s, e, self.entity, self.score, self.name, repl))
        return out


_OTP_CTX = r"(?:otp|one[\s-]?time[\s-]?(?:password|pin|code)|verification\s+code|security\s+code|auth(?:entication)?\s+code|login\s+code|ओटीपी|सत्यापन\s*कोड|ওটিপি|যাচাই(?:করণ)?\s*কোড)"
_PW_CTX = r"(?:password|passwd|pwd|passcode|mpin|upi\s*pin|atm\s*pin|\bpin\b(?!\s*code)|पासवर्ड|पिन|পাসওয়ার্ড|পিন)"
_ACCT_CTX = r"(?:a/c|acct|account(?:\s+(?:no|number))?|खाता(?:\s*संख्या)?|অ্যাকাউন্ট|হিসাব\s*নম্বর)"


def _upi_repl(m: re.Match[str]) -> str:
    return f"[UPI_ID_REDACTED]@{m.group('handle').lower()}"


def _email_repl(m: re.Match[str]) -> str:
    return f"[EMAIL_REDACTED]@{m.group('domain').lower()}"


_UPI_HANDLES = (
    "ybl|ibl|axl|okaxis|okhdfcbank|okicici|oksbi|paytm|upi|apl|yapl|axisbank|icici|sbi|hdfcbank|kotak|"
    "barodampay|aubank|idfcbank|indus|federal|rbl|yesbank|freecharge|jupiteraxis|slc|pingpay|waicici|wahdfcbank|wasbi|naviaxis|timecosmos"
)

RECOGNIZERS: list[Recognizer] = [
    Recognizer("otp_after_context", "OTP", re.compile(rf"(?i){_OTP_CTX}\D{{0,25}}?\b(\d{{4,8}})\b"), 0.95, group=1),
    Recognizer("otp_before_context", "OTP", re.compile(rf"(?i)\b(\d{{4,8}})\b(?=\s*(?:is|is\s+your|is\s+the|=)?\s*(?:your\s+)?{_OTP_CTX})"), 0.9, group=1),
    Recognizer("password", "PASSWORD", re.compile(rf"(?i){_PW_CTX}\s*(?:is|was|:|=|-|है|হল)?\s*[:=]?\s*([^\s,;]{{4,64}})"), 0.85, group=1,
               validate=lambda m: m.group(1).lower() not in {"code", "number", "change", "reset", "please", "kindly"}),
    Recognizer("cvv", "CARD_CVV", re.compile(r"(?i)\b(?:cvv|cvc|cvv2)\b\D{0,6}(\d{3,4})\b"), 0.95, group=1),
    Recognizer("card_number", "CARD_NUMBER", re.compile(r"\b(?:\d[ -]?){12,18}\d\b"), 0.9,
               validate=lambda m: 13 <= len(_digits(m.group(0))) <= 19 and luhn_valid(_digits(m.group(0)))),
    Recognizer("aadhaar", "AADHAAR", re.compile(r"\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b"), 0.9,
               validate=lambda m: verhoeff_valid(_digits(m.group(0)))),
    Recognizer("aadhaar_context", "AADHAAR", re.compile(r"(?i)(?:aadhaar|aadhar|uid|आधार|আধার)\D{0,20}(\d{4}[\s-]?\d{4}[\s-]?\d{4})\b"), 0.8, group=1),
    Recognizer("pan", "PAN", re.compile(r"\b[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]\b"), 0.85),
    Recognizer("bank_account", "BANK_ACCOUNT", re.compile(rf"(?i){_ACCT_CTX}\D{{0,15}}(\d{{9,18}})\b"), 0.85, group=1),
    Recognizer("upi_id", "UPI_ID", re.compile(rf"(?i)\b[a-z0-9.\-_]{{2,64}}@(?P<handle>{_UPI_HANDLES})\b(?!\.)"), 0.9, replace=_upi_repl),
    Recognizer("email", "EMAIL", re.compile(r"(?i)\b[a-z0-9._%+\-]{1,64}@(?P<domain>[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?)+)\b"), 0.9, replace=_email_repl),
    Recognizer("phone_in", "PHONE", re.compile(r"(?<![\w/])(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b"), 0.8),
    Recognizer("phone_intl", "PHONE", re.compile(r"(?<![\w/])\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b"), 0.7),
    Recognizer("aws_key", "API_KEY", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), 0.99),
    Recognizer("google_key", "API_KEY", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b"), 0.99),
    Recognizer("github_token", "ACCESS_TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b"), 0.99),
    Recognizer("slack_token", "ACCESS_TOKEN", re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{10,}\b"), 0.99),
    Recognizer("stripe_key", "API_KEY", re.compile(r"\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b"), 0.99),
    Recognizer("jwt", "ACCESS_TOKEN", re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b"), 0.99),
    Recognizer("private_key", "PRIVATE_KEY", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"), 0.99),
    Recognizer("generic_secret", "SECRET", re.compile(r"(?i)\b(?:api[_\-\s]?key|secret|access[_\-\s]?token|auth[_\-\s]?token|bearer)\s*[:=]?\s*([A-Za-z0-9_\-./+]{16,})"), 0.85, group=1),
    Recognizer("url_secret_param", "URL_SECRET", re.compile(r"(?i)[?&](?:token|access_token|auth|key|apikey|api_key|otp|password|pwd|session|sid|code|signature|sig)=([^&\s#]{4,})"), 0.9, group=1),
]

# Presidio entity names we accept from its built-in NER, mapped to our types.
_PRESIDIO_ENTITIES = {"PERSON": "PERSON_NAME"}
_PRESIDIO_MIN_SCORE = 0.85


@dataclass
class RedactionResult:
    redacted_text: str
    entities: list[dict]
    detected_types: list[str]
    redacted_count: int
    engine: str
    limitations: list[str]


def _resolve_overlaps(spans: list[Span]) -> list[Span]:
    spans = sorted(spans, key=lambda s: (s.start, -(s.end - s.start), -s.score))
    kept: list[Span] = []
    for s in spans:
        if kept and s.start < kept[-1].end:
            prev = kept[-1]
            if (s.end - s.start, s.score) > (prev.end - prev.start, prev.score):
                kept[-1] = s
            continue
        kept.append(s)
    return kept


class PrivacyGateway:
    def __init__(self, use_presidio: bool = True) -> None:
        self._analyzer = None
        self._limitations: list[str] = []
        if use_presidio:
            self._analyzer = _build_presidio()
        if self._analyzer is None:
            self._limitations.append("Name detection (NER) unavailable: Presidio/spaCy model not loaded; pattern recognizers still active.")

    @property
    def engine(self) -> str:
        return "presidio+custom" if self._analyzer is not None else "custom"

    def detect(self, text: str) -> list[Span]:
        norm = normalize_digits(text)
        spans: list[Span] = []
        if self._analyzer is not None:
            try:
                for r in self._analyzer.analyze(text=norm, language="en"):
                    name = r.recognition_metadata.get("recognizer_name", "") if r.recognition_metadata else ""
                    if r.entity_type in _PRESIDIO_ENTITIES:
                        # The English model mislabels Devanagari/Bengali words; accept Latin-script names only.
                        if r.score >= _PRESIDIO_MIN_SCORE and re.fullmatch(r"[A-Za-z][A-Za-z .'\-]{1,60}", norm[r.start:r.end]):
                            ent = _PRESIDIO_ENTITIES[r.entity_type]
                            spans.append(Span(r.start, r.end, ent, r.score, "presidio_spacy", f"[{ent}_REDACTED]"))
                    elif name.startswith("fraudx:"):
                        rec = _BY_NAME[name.split(":", 1)[1]]
                        spans.append(Span(r.start, r.end, r.entity_type, r.score, rec.name, _replacement(rec, norm, r.start, r.end)))
            except Exception:  # Presidio failure must not disable redaction
                logger.warning("presidio analyze failed; falling back to custom recognizers")
                spans = []
        if not spans or self._analyzer is None:
            spans = [s for rec in RECOGNIZERS for s in rec.find(norm)] + [s for s in spans if s.recognizer == "presidio_spacy"]
        return _resolve_overlaps(spans)

    def redact(self, text: str) -> RedactionResult:
        spans = self.detect(text)
        out, cursor = [], 0
        for s in spans:
            out.append(text[cursor:s.start])
            out.append(s.replacement)
            cursor = s.end
        out.append(text[cursor:])
        types = sorted({s.entity for s in spans})
        return RedactionResult(
            redacted_text="".join(out),
            entities=[{"type": s.entity, "start": s.start, "end": s.end, "score": round(s.score, 2), "recognizer": s.recognizer} for s in spans],
            detected_types=types,
            redacted_count=len(spans),
            engine=self.engine,
            limitations=list(self._limitations)
            + ["Pattern-based detection can miss sensitive data written in unusual formats; review the preview before sharing."],
        )

    def residual_leaks(self, text: str) -> list[str]:
        """Entity types still detectable in already-redacted text (used by the critic)."""
        return sorted({s.entity for s in self.detect(text)})


_BY_NAME = {r.name: r for r in RECOGNIZERS}


def _replacement(rec: Recognizer, text: str, start: int, end: int) -> str:
    if rec.replace is None:
        return f"[{rec.entity}_REDACTED]"
    for m in rec.pattern.finditer(text):
        if m.span(rec.group) == (start, end):
            return rec.replace(m)
    return f"[{rec.entity}_REDACTED]"


def _build_presidio():
    try:
        from presidio_analyzer import AnalyzerEngine, EntityRecognizer, RecognizerResult
        from presidio_analyzer.nlp_engine import NlpEngineProvider
    except ImportError:
        return None

    class _Adapter(EntityRecognizer):
        def __init__(self, rec: Recognizer) -> None:
            self._rec = rec
            super().__init__(supported_entities=[rec.entity], name=f"fraudx:{rec.name}", supported_language="en")

        def load(self) -> None:
            pass

        def analyze(self, text, entities, nlp_artifacts=None):
            return [
                RecognizerResult(s.entity, s.start, s.end, s.score, recognition_metadata={"recognizer_name": self.name})
                for s in self._rec.find(text)
            ]

    try:
        provider = NlpEngineProvider(nlp_configuration={"nlp_engine_name": "spacy", "models": [{"lang_code": "en", "model_name": "en_core_web_sm"}]})
        engine = AnalyzerEngine(nlp_engine=provider.create_engine(), supported_languages=["en"])
        # Only our recognizers plus spaCy PERSON: Presidio's other built-ins overlap ours or are US-specific.
        for r in list(engine.registry.recognizers):
            if r.name != "SpacyRecognizer":
                engine.registry.remove_recognizer(r.name)
        for rec in RECOGNIZERS:
            engine.registry.add_recognizer(_Adapter(rec))
        return engine
    except Exception as e:  # model missing, incompatible version, ...
        logger.warning("presidio unavailable: %s", type(e).__name__)
        return None


@lru_cache
def get_gateway() -> PrivacyGateway:
    return PrivacyGateway()
