"""Reputation agent: reviewed FRAUDX indicators + external provider verdicts (never fetches the URL)."""
from __future__ import annotations

import asyncio
import time

from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding
from app.services.url_analysis import analyze_url, lookup_targets

ORDER = {"VERIFIED_MALICIOUS": 3, "SUSPICIOUS": 2, "NO_THREAT_DETECTED": 1, "UNKNOWN": 0}


async def lookup_indicators(convex, targets: list[str]) -> list[dict]:
    if convex is None or not targets:
        return []
    try:
        return await convex.call("threats.lookup", {"targets": targets, "now": int(time.time() * 1000)}, retries=0)
    except Exception:
        return []


async def reputation_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    urls = [u for u in state.get("extraction", {}).get("facts", {}).get("urls", [])][:3]
    if not urls:
        return AgentResult(agent="reputation", state="unknown", error="no_urls")
    findings: list[Finding] = []
    sources, verdicts, statuses = [], [], []
    for u in urls:
        facts = analyze_url(u["normalized"])
        targets = lookup_targets(facts)
        indicators, rep = await asyncio.gather(
            lookup_indicators(deps.convex, targets),
            deps.reputation.check(facts, timeout=4.0, deep=True),
        )
        for ind in indicators:
            sev = 1.0 if ind["verdict"] == "VERIFIED_MALICIOUS" else 0.7
            findings.append(Finding(
                findingId=Finding.make_id("reputation", "reviewed_indicator", ind["indicatorId"]),
                agent="reputation", indicatorType="reviewed_threat_indicator", evidenceGroup="url_reputation", severity=sev,
                excerpt=None, independenceGroup="rep_indicator", origin="provider", verification="verified",
                sourceRef=f"indicator:{ind['indicatorId']}",
                explanation=f"{ind['target']} matches a reviewed NOXIS threat indicator ({ind['verdict']}, source: {ind['source']}"
                            + (", synthetic test fixture" if ind.get("synthetic") else "") + ").",
            ))
            verdicts.append(ind["verdict"])
        statuses.append(rep["status"])
        verdicts.append(rep["verdict"])
        for s in rep["sources"]:
            sources.append({**s, "url": facts.normalized})
            if s["status"] != "ok":
                continue
            sev = {"VERIFIED_MALICIOUS": 1.0, "SUSPICIOUS": 0.6, "NO_THREAT_DETECTED": 0.0}.get(s["verdict"])
            if sev is None:
                continue
            findings.append(Finding(
                findingId=Finding.make_id("reputation", f"provider:{s['provider']}", facts.normalized),
                agent="reputation", indicatorType=f"provider_{s['verdict'].lower()}", evidenceGroup="url_reputation", severity=sev,
                excerpt=None, independenceGroup="rep_provider", origin="provider",
                verification="verified" if s["verdict"] != "NO_THREAT_DETECTED" else "observed",
                sourceRef=f"provider:{s['provider']}@{s['observedAt']}",
                explanation=s.get("displayNotice") or f"{s['provider']} verdict: {s['verdict']}",
            ))
    verdict = max(verdicts, key=lambda v: ORDER[v]) if verdicts else "UNKNOWN"
    provider_ok = any(st == "ok" for st in statuses)
    await deps.emit("REPUTATION_CHECK_COMPLETED", {"verdict": verdict, "urlsChecked": len(urls), "providerStatus": sorted(set(statuses))})
    return AgentResult(
        agent="reputation", state="success" if provider_ok or findings else "unknown",
        findings=findings, coverage={"url_reputation": 1.0 if provider_ok else 0.35},
        data={"verdict": verdict, "sources": sources, "providerStatus": sorted(set(statuses))},
        error=None if provider_ok else "provider_" + (statuses[0] if statuses else "unavailable"),
    )
