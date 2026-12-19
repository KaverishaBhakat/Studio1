"""Agent 3 - Financial risk: advance fees, payment demands, investment/refund/loan lures, UPI and QR payment payloads.

UPI IDs are never "verified": FRAUDX has no authorised source for payee ownership.
"""
from __future__ import annotations

from app.agents.base import ai_allowed
from app.agents.lexical import GeminiUnavailable, ai_findings, lexicon_findings, tactic_model
from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding
from app.services.lexicon import FINANCIAL_RULES

TACTICS = ("advance_fee", "recruitment_fee", "upi_payment_request", "investment_promise", "refund_or_cashback_lure",
           "loan_pretext", "bank_detail_request", "receive_money_qr_trick", "suspicious_payment_demand")
INDEPENDENCE = {"advance_fee": "fin_fee", "recruitment_fee": "fin_fee", "upi_payment_request": "fin_upi", "investment_promise": "fin_invest",
                "refund_or_cashback_lure": "fin_refund", "loan_pretext": "fin_loan", "bank_detail_request": "fin_bank",
                "receive_money_qr_trick": "fin_qr", "suspicious_payment_demand": "fin_amount"}
SCHEMA = tactic_model(TACTICS, "Financial")
TASK = ("Identify financial-fraud indicators in the message (upfront fees, payment demands, unrealistic returns, refund or loan pretexts, "
        "requests for bank details). Only list an indicator if an exact excerpt shows it. Do not claim who owns any account or UPI ID.")


def qr_findings(qr: dict | None) -> list[Finding]:
    out = []
    for p in (qr or {}).get("payloads", []):
        if p.get("type") != "upi_payment":
            continue
        upi = p.get("upi", {})
        detail = f"amount {upi.get('amount')} {upi.get('currency') or ''}".strip() if upi.get("amount") else "no fixed amount"
        out.append(Finding(
            findingId=Finding.make_id("financial", "qr_upi_payment", f"{upi.get('payeeHandleProvider')}|{upi.get('amount')}"),
            agent="financial", indicatorType="qr_upi_payment", evidenceGroup="financial", severity=0.5,
            excerpt=None, independenceGroup="fin_qr", origin="deterministic", verification="observed", sourceRef="qr:decoded_payload",
            explanation=f"The QR code encodes a UPI *payment* ({detail}). Scanning it and entering your PIN sends money; it cannot be used to receive money.",
        ))
    return out


async def financial_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    text = state.get("text", "")
    findings = lexicon_findings("financial", text, FINANCIAL_RULES) + qr_findings(state.get("qr"))
    coverage, used_ai, err = 0.6, False, None
    if ai_allowed(state, deps):
        try:
            ai, dropped = await ai_findings(deps.gemini, "financial", "financial", TASK, SCHEMA, text, INDEPENDENCE)
            findings += ai
            coverage, used_ai = 1.0, True
            if dropped:
                err = f"{dropped} ungrounded AI finding(s) discarded"
        except GeminiUnavailable as e:
            err = f"ai_unavailable:{e}"
    signals = sorted({f.indicatorType for f in findings if f.severity >= 0.5 and f.indicatorType != "payment_demand_amount"})
    return AgentResult(agent="financial", state="success", findings=findings, coverage={"financial": coverage},
                       data={"financialSignals": signals}, usedAi=used_ai, error=err)
