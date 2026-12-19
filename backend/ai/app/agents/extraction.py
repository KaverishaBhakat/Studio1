"""Agent 1 - Extraction: normalize input, OCR (with consent), language, URLs, entities, requested actions.

Output separates `facts` (deterministically observed) from `interpretations`
(Gemini output whose excerpts were verified to occur in the redacted text).
"""
from __future__ import annotations

from pydantic import BaseModel, Field

from app.agents.base import ai_allowed
from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult
from app.services.gemini import GeminiUnavailable, grounded
from app.services.identity import claimed_organizations, sender_domains
from app.services.language import detect_language
from app.services.lexicon import ACTION_RULES, FINANCIAL_RULES, match_rules
from app.services.url_analysis import UrlRejected, analyze_url, extract_urls


class AiSpan(BaseModel):
    value: str = Field(max_length=200)
    excerpt: str = Field(max_length=400, description="Exact quote from the input supporting the value")


class AiExtraction(BaseModel):
    claimed_organization: AiSpan | None = None
    claimed_identity: AiSpan | None = Field(None, description="Who the sender claims to be (role/person/department)")
    requested_actions: list[AiSpan] = Field(default_factory=list, max_length=8)
    payment_demands: list[AiSpan] = Field(default_factory=list, max_length=6)
    credential_requests: list[AiSpan] = Field(default_factory=list, max_length=6)
    urgency_indicators: list[AiSpan] = Field(default_factory=list, max_length=6)
    suspicious_language: list[AiSpan] = Field(default_factory=list, max_length=6)


class AiOcr(BaseModel):
    text: str = Field(max_length=8000, description="All readable text in the image, verbatim, in reading order")
    sender_shown: str | None = Field(None, max_length=200, description="Sender name/number/address as displayed, if any")


EXTRACTION_TASK = (
    "Extract structured facts from the suspicious message. For every item give a short normalized `value` and an "
    "`excerpt` copied exactly from the input. Leave fields empty when the input does not contain them."
)
OCR_TASK = "Transcribe all readable text in the attached screenshot exactly. Do not summarise or translate."


async def extraction_agent(state: InvestigationState, deps: Deps) -> dict:
    text = state.get("text", "")
    limitations: list[str] = []
    used_ai = False
    ocr_status = "not_applicable"

    image = state.get("image_png")
    if image is not None:
        if deps.gemini.enabled and state.get("consent", {}).get("externalImage"):
            try:
                ocr = await deps.gemini.generate_json(OCR_TASK, AiOcr, "(screenshot attached)", image_png=image)
                redacted = deps.gateway.redact(ocr.text)
                header = "[Text extracted from screenshot by Gemini OCR; sensitive values redacted]"
                text = f"{text}\n\n{header}\n{redacted.redacted_text}".strip()
                ocr_status = "completed"
                used_ai = True
                if redacted.redacted_count:
                    limitations.append(f"{redacted.redacted_count} sensitive value(s) found in screenshot text were redacted after OCR; the image itself was processed by Gemini with your consent.")
            except GeminiUnavailable as e:
                ocr_status = f"unavailable:{e}"
                limitations.append("Screenshot text could not be extracted (AI unavailable); only QR content and any typed text were analysed.")
        else:
            ocr_status = "skipped_no_consent" if deps.gemini.enabled else "skipped_ai_not_configured"
            limitations.append("The screenshot was not sent to external AI (no consent or AI not configured); sensitive regions could not be masked locally, so only QR content was analysed.")

    qr = state.get("qr") or {}
    qr_urls = [p["url"] for p in qr.get("payloads", []) if p.get("type") == "url"]
    raw_urls = qr_urls + extract_urls(text)
    urls, domains, rejected = [], [], []
    for u in raw_urls[:15]:
        try:
            facts = analyze_url(u)
        except UrlRejected as e:
            rejected.append({"url": u[:200], "reason": e.code})
            continue
        urls.append({"normalized": facts.normalized, "host": facts.host, "hostUnicode": facts.host_unicode,
                     "registrableDomain": facts.registrable_domain, "eligibleForLookup": facts.eligible_for_lookup,
                     "ineligibleReason": facts.ineligible_reason, "fromQr": u in qr_urls})
        if facts.registrable_domain not in domains and not facts.is_ip:
            domains.append(facts.registrable_domain)

    lang = detect_language(text)
    actions = sorted({r.indicator.removeprefix("action_") for r, _, _ in match_rules(text, ACTION_RULES, 1)})
    amounts = [m for r, m, _ in match_rules(text, FINANCIAL_RULES, 3) if r.indicator == "payment_demand_amount"]
    facts = {
        "language": lang,
        "urls": urls,
        "rejectedUrls": rejected,
        "publicDomains": domains,
        "senderDomains": sender_domains(text),
        "claimedOrganizations": claimed_organizations(text),
        "requestedActions": actions,
        "paymentAmounts": amounts[:5],
        "qrPayloadTypes": [p.get("type") for p in qr.get("payloads", [])],
        "qrStatus": qr.get("status", "not_applicable"),
        "ocrStatus": ocr_status,
    }

    interpretations: list[dict] = []
    dropped = 0
    if ai_allowed(state, deps) and text.strip():
        try:
            ai = await deps.gemini.generate_json(EXTRACTION_TASK, AiExtraction, text)
            used_ai = True
            for field_name in AiExtraction.model_fields:
                val = getattr(ai, field_name)
                for span in (val if isinstance(val, list) else [val] if val else []):
                    if grounded(span.excerpt, text):
                        interpretations.append({"field": field_name, "value": span.value, "excerpt": span.excerpt, "kind": "ai_interpretation"})
                    else:
                        dropped += 1
        except GeminiUnavailable as e:
            limitations.append(f"AI extraction unavailable ({e}); deterministic extraction only.")
    if dropped:
        limitations.append(f"{dropped} AI-extracted item(s) were discarded because their quoted evidence was not found in the input.")

    state_name = "success" if text.strip() or qr.get("payloads") else "unknown"
    result = AgentResult(agent="extraction", state=state_name, data={"urls": len(urls), "interpretations": len(interpretations)}, usedAi=used_ai)
    await deps.emit("EXTRACTION_COMPLETED", {"urls": len(urls), "domains": len(domains), "language": lang["language"],
                                             "ocr": ocr_status, "aiInterpretations": len(interpretations)})
    return {
        "text": text,
        "language": lang,
        "extraction": {"facts": facts, "interpretations": interpretations},
        "agent_results": [result],
        "limitations": limitations,
    }
