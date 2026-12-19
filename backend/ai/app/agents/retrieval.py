"""Agent 6 - Retrieval: reviewed scam patterns via Convex Vector Search, with exact-indicator fallback.

Similarity is reported as retrieval similarity, never as a fraud probability.
"""
from __future__ import annotations

from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding
from app.services.gemini import GeminiUnavailable


def _severity(match: dict, threshold: float) -> float:
    if match["matchType"] == "exact_domain":
        return 0.9
    if match["matchType"] == "exact_keywords":
        return 0.45
    sim = match.get("similarity") or 0
    if sim < threshold:
        return 0.0
    return round(min(0.8, 0.3 + (sim - threshold) / max(1e-6, 1 - threshold) * 0.5), 2)


async def retrieval_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    text = state.get("text", "")
    if deps.convex is None:
        return AgentResult(agent="retrieval", state="unknown", error="knowledge_base_unavailable")
    facts = state.get("extraction", {}).get("facts", {})
    k = deps.settings.rag_top_k
    threshold = deps.settings.campaign_similarity_threshold
    vector_status, matches = "not_attempted", []
    if deps.gemini.enabled and state.get("consent", {}).get("externalAi"):
        try:
            [vec] = await deps.gemini.embed([text[:6000]], task_type="RETRIEVAL_QUERY")
            matches = await deps.convex.call("patterns.vectorSearch", {"vector": vec, "limit": k}, retries=1)
            vector_status = "ok"
        except GeminiUnavailable as e:
            vector_status = f"embedding_unavailable:{e}"
        except Exception as e:
            vector_status = f"vector_search_unavailable:{type(e).__name__}"
    try:
        exact = await deps.convex.call("patterns.exactMatch", {"text": text[:20000], "domains": facts.get("publicDomains", []), "limit": k}, retries=1)
        exact_status = "ok"
    except Exception as e:
        exact, exact_status = [], f"unavailable:{type(e).__name__}"

    merged: dict[str, dict] = {}
    for m in exact + matches:
        cur = merged.get(m["patternKey"])
        if cur is None or (m["matchType"].startswith("exact") and not cur["matchType"].startswith("exact")):
            merged[m["patternKey"]] = {**m, "similarity": m.get("similarity") if m.get("similarity") is not None else (cur or {}).get("similarity")}
        elif m.get("similarity") is not None:
            cur["similarity"] = m["similarity"]
    related = sorted(merged.values(), key=lambda m: (not m["matchType"].startswith("exact"), -(m.get("similarity") or 0)))[:k]

    findings = []
    for m in related:
        sev = _severity(m, threshold)
        if sev <= 0:
            continue
        findings.append(Finding(
            findingId=Finding.make_id("retrieval", "pattern_match", m["patternKey"]),
            agent="retrieval", indicatorType=f"pattern_match_{m['matchType']}", evidenceGroup="scam_patterns", severity=sev,
            excerpt=(m["matchedIndicators"]["domains"] or m["matchedIndicators"]["keywords"] or [None])[0],
            independenceGroup="patterns", origin="retrieval", verification="observed",
            sourceRef=f"pattern:{m['patternKey']}|source:{m['source']['sourceId']}",
            explanation=f"Resembles reviewed {m['category']} pattern '{m['title']}'"
                        + (f" (retrieval similarity {m['similarity']:.2f}; not a fraud probability)" if m.get("similarity") else " (shared indicators)")
                        + (" [synthetic pattern]" if m.get("synthetic") else "") + ".",
        ))
    if findings:
        # Exact-domain matches excerpt may not be verbatim text: drop excerpts not present.
        for f in findings:
            if f.excerpt and f.excerpt.lower() not in text.lower():
                f.excerpt = None
    ok = vector_status == "ok" or exact_status == "ok"
    coverage = 1.0 if vector_status == "ok" else 0.6 if exact_status == "ok" else 0.0
    await deps.emit("PATTERNS_RETRIEVED", {"vector": vector_status, "exact": exact_status, "matches": len(related)})
    return AgentResult(
        agent="retrieval", state="success" if ok else "error", findings=findings, coverage={"scam_patterns": coverage},
        data={"relatedPatterns": related, "vectorStatus": vector_status, "exactStatus": exact_status,
              "topCategory": related[0]["category"] if related and findings else None},
        usedAi=vector_status == "ok", error=None if vector_status == "ok" else vector_status,
    )
