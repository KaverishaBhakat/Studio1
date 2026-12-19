"""Deterministic, versioned risk policy. Independent of Gemini.

The score is an evidence-weighted index, NOT a probability of fraud.

Policy 1.1:
- Groups and maximum weights: url_reputation 35, site_content 30, identity 20,
  social_engineering 20, financial 15, scam_patterns 10. (1.0 had no site_content.)
- Within a group, findings sharing an independence group are correlated: only
  the strongest counts. Independent indicators combine as 1 - prod(1 - s).
- Score = 100 * sum(contributions) / sum(weights of applicable groups that
  were evaluated at all). Groups nobody could evaluate are excluded from the
  score and show up as reduced coverage instead.
- Coverage = sum(weight * evaluated fraction) / sum(applicable weights).
- Bands: <30 LOW, <60 MODERATE, <80 HIGH, else CRITICAL. With coverage below
  MIN_EVIDENCE_COVERAGE the band is INCONCLUSIVE unless the score is already
  HIGH or above (found evidence counts; missing evidence never implies safety).
- A provider-verified or reviewed malicious indicator sets a floor of 80.
- Site inspection of the live page sets a floor of 70 when its deterministic
  checks rate the page "dangerous" and 45 when "suspicious" (its AI opinion
  alone can never produce either verdict).
- Enforcement (BLOCK / WARN / NONE) is decided separately from the band.
  AI-only findings can never produce BLOCK.
"""
from __future__ import annotations

from dataclasses import dataclass

from app.models.findings import AgentResult, Finding

WEIGHTS = {"url_reputation": 35, "site_content": 30, "identity": 20, "social_engineering": 20, "financial": 15, "scam_patterns": 10}
BANDS = [(80, "CRITICAL"), (60, "HIGH"), (30, "MODERATE"), (0, "LOW")]
VERIFIED_MALICIOUS_FLOOR = 80
SITE_FLOORS = {"dangerous": 70.0, "suspicious": 45.0}


@dataclass
class RiskInput:
    findings: list[Finding]
    agent_results: list[AgentResult]
    applicable_groups: set[str]


def dedupe_findings(findings: list[Finding]) -> list[Finding]:
    """Same finding id from several sources collapses to the strongest instance."""
    best: dict[str, Finding] = {}
    for f in findings:
        cur = best.get(f.findingId)
        if cur is None or f.severity > cur.severity:
            best[f.findingId] = f
    return sorted(best.values(), key=lambda f: (-f.severity, f.findingId))


def _band(score: float) -> str:
    for threshold, name in BANDS:
        if score >= threshold:
            return name
    return "LOW"


def calculate(inp: RiskInput, policy_version: str, min_coverage: float) -> dict:
    groups = {g: w for g, w in WEIGHTS.items() if g in inp.applicable_groups}
    total_weight = sum(groups.values()) or 1

    coverage_by_group: dict[str, float] = {g: 0.0 for g in groups}
    for r in inp.agent_results:
        for g, frac in r.coverage.items():
            if g in coverage_by_group:
                coverage_by_group[g] = max(coverage_by_group[g], min(1.0, frac))

    contributions = []
    score_sum = 0.0
    for g, w in groups.items():
        per_indep: dict[str, Finding] = {}
        for f in inp.findings:
            if f.evidenceGroup != g or f.severity <= 0:
                continue
            cur = per_indep.get(f.independenceGroup)
            if cur is None or f.severity > cur.severity:
                per_indep[f.independenceGroup] = f
        remaining = 1.0
        for f in per_indep.values():
            remaining *= 1 - f.severity
        strength = 1 - remaining
        contrib = w * strength
        score_sum += contrib
        contributions.append({
            "group": g,
            "maxWeight": w,
            "strength": round(strength, 3),
            "contribution": round(contrib, 2),
            "coverage": round(coverage_by_group[g], 2),
            "countedFindingIds": sorted(f.findingId for f in per_indep.values()),
        })

    coverage = sum(w * coverage_by_group[g] for g, w in groups.items()) / total_weight
    observed_weight = sum(w for g, w in groups.items() if coverage_by_group[g] > 0)
    score = round(100 * score_sum / observed_weight, 1) if observed_weight else 0.0
    rules_applied = []

    verified = [f for f in inp.findings if f.evidenceGroup == "url_reputation" and f.verification == "verified" and f.severity >= 1.0]
    if verified and score < VERIFIED_MALICIOUS_FLOOR:
        score = float(VERIFIED_MALICIOUS_FLOOR)
        rules_applied.append({"rule": "verified_malicious_floor", "findingIds": [f.findingId for f in verified]})

    site = next((r for r in inp.agent_results if r.agent == "site_inspection" and "site_content" in groups), None)
    site_verdict = ((site.data.get("report") or {}).get("verdict") if site else None)
    if site_verdict in SITE_FLOORS and score < SITE_FLOORS[site_verdict]:
        score = SITE_FLOORS[site_verdict]
        rules_applied.append({"rule": f"site_inspection_{site_verdict}_floor", "floor": SITE_FLOORS[site_verdict]})

    band = _band(score)
    if coverage < min_coverage and band in ("LOW", "MODERATE"):
        rules_applied.append({"rule": "insufficient_coverage", "coverage": round(coverage, 2), "minimum": min_coverage})
        band = "INCONCLUSIVE"

    return {
        "score": None if band == "INCONCLUSIVE" else score,
        "rawScore": score,
        "band": band,
        "coverage": round(coverage, 2),
        "policyVersion": policy_version,
        "contributions": contributions,
        "rulesApplied": rules_applied,
        "conflicts": find_conflicts(inp.findings, inp.agent_results),
        "disclaimer": "Evidence-weighted index under a fixed policy; not a probability of fraud.",
    }


def find_conflicts(findings: list[Finding], results: list[AgentResult]) -> list[dict]:
    """Disagreements are preserved and surfaced, never silently resolved."""
    conflicts = []
    rep = next((r for r in results if r.agent == "reputation"), None)
    structural = [f for f in findings if f.evidenceGroup in ("url_reputation", "identity") and f.origin == "deterministic" and f.severity >= 0.5]
    if rep and rep.data.get("verdict") == "NO_THREAT_DETECTED" and structural:
        conflicts.append({
            "type": "provider_clean_vs_structural_signals",
            "detail": "The reputation provider has no listing, but the URL shows suspicious structural signals. Newly created scam sites are often unlisted.",
            "findingIds": [f.findingId for f in structural],
        })
    ident = next((r for r in results if r.agent == "domain_identity"), None)
    se = [f for f in findings if f.evidenceGroup in ("social_engineering", "financial") and f.severity >= 0.6]
    if ident and ident.data.get("identity", {}).get("status") == "CONSISTENT" and se:
        conflicts.append({
            "type": "consistent_identity_vs_manipulation",
            "detail": "Domains match the claimed organisation, yet the message uses pressure or payment tactics. Official domains can be spoofed in display names or compromised.",
            "findingIds": [f.findingId for f in se],
        })
    return conflicts


def enforcement(reputation_verdict: str, reviewed_indicator: dict | None, band: str) -> dict:
    """Browser enforcement policy, separate from risk bands."""
    if reviewed_indicator and reviewed_indicator.get("verdict") == "VERIFIED_MALICIOUS":
        return {"action": "BLOCK", "reason": "reviewed_indicator", "indicatorId": reviewed_indicator.get("indicatorId")}
    if reputation_verdict == "VERIFIED_MALICIOUS":
        return {"action": "BLOCK", "reason": "fresh_provider_listing"}
    if reviewed_indicator or reputation_verdict == "SUSPICIOUS" or band in ("HIGH", "CRITICAL"):
        return {"action": "WARN", "reason": "suspicious_signals"}
    return {"action": "NONE", "reason": "no_enforcement_trigger"}
