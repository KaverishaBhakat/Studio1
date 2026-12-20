"""Agent 7 - Synthesis: deterministic report skeleton plus an optional Gemini narrative.

The narrative may only restate validated findings and must cite their ids.
"""
from __future__ import annotations

import json
from typing import Literal

from pydantic import BaseModel, Field

from app.agents.base import ai_allowed
from app.graph.state import Deps, InvestigationState
from app.models.findings import Finding
from app.services.gemini import GeminiUnavailable
from app.services.geniffy_memory import EMPTY_MEMORY_TEXT, wrap_memory

CATEGORIES = ("job_scam", "banking_scam", "phishing", "fake_delivery", "lottery_scam", "investment_scam", "digital_arrest",
              "loan_scam", "qr_scam", "impersonation", "fake_customer_support", "credential_harvesting")

_INDICATOR_CATEGORY = [
    ("digital_arrest_claim", "digital_arrest"), ("recruitment_fee", "job_scam"), ("investment_promise", "investment_scam"),
    ("receive_money_qr_trick", "qr_scam"), ("qr_upi_payment", "qr_scam"), ("loan_pretext", "loan_scam"), ("fake_reward", "lottery_scam"),
    ("homoglyph_brand_imitation", "phishing"), ("lookalike_domain", "phishing"), ("brand_in_unofficial_domain", "phishing"),
    ("refund_or_cashback_lure", "fake_customer_support"), ("credential_request", "credential_harvesting"),
    ("sender_domain_mismatch", "impersonation"), ("authority_impersonation", "impersonation"),
]

LABELS = {
    "en": {"intro": "NOXIS found {n} warning sign(s).", "band": "Risk band: {band} (evidence coverage {cov}%).", "main": "Main signals: {sig}.",
           "none": "No specific warning signs were detected in the evidence that could be checked.", "inconclusive": "There was not enough evidence coverage to rate this message; absence of warning signs does not mean it is safe."},
    "hi": {"intro": "NOXIS को {n} चेतावनी संकेत मिले।", "band": "जोखिम स्तर: {band} (साक्ष्य कवरेज {cov}%)।", "main": "मुख्य संकेत: {sig}।",
           "none": "जांचे जा सके साक्ष्यों में कोई विशेष चेतावनी संकेत नहीं मिला।", "inconclusive": "इस संदेश को आंकने के लिए पर्याप्त साक्ष्य नहीं थे; चेतावनी संकेत न मिलने का अर्थ यह नहीं कि यह सुरक्षित है।"},
    "bn": {"intro": "NOXIS {n}টি সতর্কতা সংকেত পেয়েছে।", "band": "ঝুঁকির স্তর: {band} (প্রমাণ কভারেজ {cov}%)।", "main": "প্রধান সংকেত: {sig}।",
           "none": "যাচাইযোগ্য প্রমাণে কোনো নির্দিষ্ট সতর্কতা সংকেত পাওয়া যায়নি।", "inconclusive": "এই বার্তাটি মূল্যায়নের জন্য যথেষ্ট প্রমাণ ছিল না; সতর্কতা সংকেত না থাকা মানেই নিরাপদ নয়।"},
}


class AiSynthesis(BaseModel):
    summary: str = Field(max_length=700, description="2-3 sentence plain-language summary for the user")
    explanation: str = Field(max_length=1500, description="Evidence-backed explanation that references findings by id in [brackets]")
    category: Literal[CATEGORIES] | None = None  # type: ignore[valid-type]
    cited_finding_ids: list[str] = Field(default_factory=list, max_length=30)


def deterministic_category(findings: list[Finding], top_pattern_category: str | None) -> str | None:
    strong = [f for f in findings if f.severity >= 0.45]
    if not strong:
        return None
    if top_pattern_category in CATEGORIES:
        return top_pattern_category
    types = {f.indicatorType for f in strong}
    for indicator, cat in _INDICATOR_CATEGORY:
        if indicator in types:
            return cat
    return None


def template_summary(findings: list[Finding], risk: dict, lang: str) -> str:
    L = LABELS.get(lang, LABELS["en"])
    signals = [f for f in findings if f.severity > 0 and f.evidenceGroup != "privacy"]
    parts = []
    if risk["band"] == "INCONCLUSIVE":
        parts.append(L["inconclusive"])
    elif not signals:
        parts.append(L["none"])
    else:
        parts.append(L["intro"].format(n=len(signals)))
    parts.append(L["band"].format(band=risk["band"], cov=int(round(risk["coverage"] * 100))))
    if signals:
        names = list(dict.fromkeys(f.indicatorType.replace("_", " ") for f in signals[:4]))
        parts.append(L["main"].format(sig=", ".join(names)))
    return " ".join(parts)


TASK = (
    "Write a short, calm summary and explanation of the investigation for the user in language '{lang}' "
    "(en=English, hi=Hindi, bn=Bengali). Use ONLY the findings in <retrieved_context>. Reference each finding you use by its id in "
    "square brackets, e.g. [f_abc123]. The risk band is {band}; do not contradict it and do not express it as a probability. "
    "Never say the message or site is safe or verified; say what was and was not found. Never advise paying, sharing codes, "
    "clicking links or calling numbers from the message. Choose `category` only if the findings support it, else null."
)


async def synthesis_agent(state: InvestigationState, deps: Deps) -> dict:
    attempts = state.get("synthesis_attempts", 0) + 1
    if not ai_allowed(state, deps):
        return {"synthesis": None, "synthesis_attempts": attempts}
    findings = state.get("findings", [])
    risk = state["risk"]
    lang = state.get("language", {}).get("guidance", "en")
    ctx = json.dumps([
        {"id": f.findingId, "agent": f.agent, "indicator": f.indicatorType, "group": f.evidenceGroup, "severity": f.severity,
         "excerpt": f.excerpt, "explanation": f.explanation, "verification": f.verification}
        for f in findings if f.severity > 0 or f.evidenceGroup == "privacy"
    ], ensure_ascii=False)
    feedback = ""
    if state.get("critic") and not state["critic"].get("passed"):
        feedback = "\nA reviewer rejected the previous draft for: " + "; ".join(i["detail"] for i in state["critic"]["issues"][:6])
    owner_id = state.get("owner_id", "")
    if deps.geniffy is not None and owner_id:
        briefing = await deps.geniffy.briefing(owner_id, cue=state.get("text", ""))
        memory_block = wrap_memory(briefing)
    else:
        memory_block = wrap_memory(EMPTY_MEMORY_TEXT)
    try:
        out = await deps.gemini.generate_json(memory_block + "\n\n" + TASK.format(lang=lang, band=risk["band"]) + feedback, AiSynthesis, state.get("text", ""), context=ctx, temperature=0.2)
        return {"synthesis": out.model_dump(), "synthesis_attempts": attempts}
    except GeminiUnavailable as e:
        return {"synthesis": None, "synthesis_attempts": attempts, "limitations": [f"AI narrative unavailable ({e}); template summary used."]}
