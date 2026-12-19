"""Seed the Convex knowledge base.

Usage (from backend/ai):  .venv/bin/python -m scripts.seed [--skip-embeddings]

Loads datasets/scam_patterns.json and datasets/official_domains.json, upserts
sources, patterns, official-domain references, the reviewed demo campaign link
and labelled synthetic threat indicators. When Gemini is configured it embeds
every pattern whose embedding is missing or from another model version.
Idempotent: safe to run repeatedly.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.config import get_settings  # noqa: E402
from app.services.convex import ConvexClient  # noqa: E402
from app.services.gemini import GeminiService, GeminiUnavailable  # noqa: E402

DATASETS = ROOT.parent / "datasets"
DAY_MS = 24 * 3600 * 1000

SYNTHETIC_INDICATORS = [
    # Approved: lets the demo show automatic blocking of a known (synthetic) threat.
    {"indicatorId": "fx-synth-careers-tcs-offer", "target": "careers-tcs-offer.test", "scope": "domain", "verdict": "VERIFIED_MALICIOUS",
     "source": "fraudx-synthetic-fixture", "evidenceRefs": ["pattern:job-fee-offer-letter-en", "pattern:job-fee-hr-whatsapp-en"], "approved": True},
    # Pending: lets the demo show the reviewer workflow.
    {"indicatorId": "fx-synth-parcel-indiapost", "target": "parcel-indiapost.test", "scope": "domain", "verdict": "SUSPICIOUS",
     "source": "fraudx-synthetic-fixture", "evidenceRefs": ["pattern:delivery-address-fee-en"], "approved": False},
]


def _norm(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower()).strip()


def _cos(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b)) / ((math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))) or 1)


async def main(skip_embeddings: bool) -> int:
    s = get_settings()
    convex = ConvexClient(s)
    gemini = GeminiService(s)
    corpus = json.loads((DATASETS / "scam_patterns.json").read_text())
    official = json.loads((DATASETS / "official_domains.json").read_text())

    meta = corpus["_meta"]
    await convex.call("patterns.upsertSource", {"sourceId": meta["sourceId"], "kind": "synthetic", "title": meta["title"], "notes": meta["notes"]})
    om = official["_meta"]
    await convex.call("patterns.upsertSource", {"sourceId": om["sourceId"], "kind": "public_reference", "title": om["title"], "notes": om["notes"]})
    await convex.call("patterns.upsertSource", {"sourceId": "fraudx-synthetic-fixture", "kind": "synthetic", "title": "FRAUDX synthetic demo threat fixtures",
                                                "notes": "Reserved .test domains used only for demonstrations and tests."})

    seen_text: dict[str, str] = {}
    upserted = skipped = 0
    for p in corpus["patterns"]:
        h = hashlib.sha256(_norm(p["text"]).encode()).hexdigest()
        if h in seen_text:
            print(f"  duplicate text skipped: {p['patternKey']} == {seen_text[h]}")
            skipped += 1
            continue
        seen_text[h] = p["patternKey"]
        args = {k: p[k] for k in ("patternKey", "title", "text", "category", "language", "indicators")}
        args.update({"sourceId": meta["sourceId"], "verified": bool(meta["reviewed"]), "synthetic": True})
        if p.get("campaignKey"):
            args["campaignKey"] = p["campaignKey"]
        await convex.call("patterns.upsert", args)
        upserted += 1
    print(f"patterns upserted: {upserted}, duplicates skipped: {skipped}")

    for org in official["organizations"]:
        await convex.call("patterns.upsertOfficialDomains", {"organization": org["organization"], "domains": org["domains"],
                                                             "sourceId": om["sourceId"], "reviewed": bool(om["reviewed"])})
    print(f"official-domain references: {len(official['organizations'])}")

    titles = {p["patternKey"]: p["title"] for p in corpus["patterns"]}
    for link in corpus.get("campaignLinks", []):
        await convex.call("campaigns.seedPatternLink", {"a": link["a"], "aTitle": titles[link["a"]], "b": link["b"], "bTitle": titles[link["b"]],
                                                        "category": link["category"], "signals": link["signals"]})
    print(f"reviewed campaign links: {len(corpus.get('campaignLinks', []))}")

    now = int(time.time() * 1000)
    for ind in SYNTHETIC_INDICATORS:
        args = {k: ind[k] for k in ("indicatorId", "target", "scope", "verdict", "source", "evidenceRefs")}
        args.update({"expiresAt": now + 30 * DAY_MS, "policyVersion": s.risk_policy_version, "synthetic": True})
        op = "threats.seedApprovedSynthetic" if ind["approved"] else "threats.propose"
        await convex.call(op, args)
    print(f"synthetic threat indicators: {len(SYNTHETIC_INDICATORS)} (labelled synthetic)")

    if skip_embeddings:
        print("embeddings: skipped by flag")
    elif not gemini.enabled:
        print("embeddings: SKIPPED - GEMINI_API_KEY/GEMINI_MODEL not configured; retrieval will use exact matching only")
    else:
        todo = await convex.call("patterns.listNeedingEmbedding", {"embeddingVersion": gemini.embedding_version})
        vectors: dict[str, list[float]] = {}
        for i in range(0, len(todo), 16):
            batch = todo[i:i + 16]
            try:
                embs = await gemini.embed([t["text"] for t in batch], task_type="RETRIEVAL_DOCUMENT")
            except GeminiUnavailable as e:
                print(f"embeddings: FAILED ({e}); {len(vectors)} stored before failure")
                break
            for t, vec in zip(batch, embs):
                await convex.call("patterns.setEmbedding", {"patternId": t["patternId"], "embedding": vec, "embeddingVersion": gemini.embedding_version})
                vectors[t["patternId"]] = vec
        ids = list(vectors)
        near = [(a, b, round(_cos(vectors[a], vectors[b]), 3)) for i, a in enumerate(ids) for b in ids[i + 1:] if _cos(vectors[a], vectors[b]) > 0.97]
        print(f"embeddings stored: {len(vectors)} ({gemini.embedding_version}); near-duplicates (cos>0.97): {near or 'none'}")

    print("stats:", await convex.call("patterns.stats"))
    await convex.aclose()
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-embeddings", action="store_true")
    raise SystemExit(asyncio.run(main(ap.parse_args().skip_embeddings)))
