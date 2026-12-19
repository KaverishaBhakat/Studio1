"""FRAUDX ablation benchmark on the held-out set (datasets/evaluation.json).

Configurations (as specified):
  A  Gemini only            - one structured Gemini call per example, no retrieval, no tools.
  B  Gemini + RAG           - A plus reviewed patterns retrieved from Convex (vector + exact) as context.
  C  Gemini + RAG + External + Deterministic - the full LangGraph investigation.
Additional baseline (not one of A/B/C, reported separately):
  D  Deterministic + exact-match RAG + External (no Gemini) - the full graph with Gemini disabled.

A configuration that cannot run (e.g. no GEMINI_API_KEY) is recorded as BLOCKED with the reason;
no numbers are invented for it. External reputation is used only if a provider is configured; the
held-out set uses reserved .test domains and official domains, so provider results are expected to be
UNKNOWN / NO_THREAT_DETECTED and the run records the provider status it observed.

Decision rule (fixed before measuring): an example is FLAGGED when the risk band is MODERATE, HIGH or
CRITICAL. INCONCLUSIVE and LOW are not flagged. Ambiguous-label examples are excluded from
precision/recall and reported as a band distribution.

Usage (from backend/ai, with the local Convex seeded):
  .venv/bin/python -m scripts.benchmark [--configs A,B,C,D] [--limit N] [--out ../BENCHMARK_RESULTS.md]
"""
from __future__ import annotations

import argparse
import asyncio
import json
import platform
import statistics
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from app.agents.synthesis import CATEGORIES
from app.config import APP_VERSION, get_settings
from app.graph.state import Deps
from app.graph.workflow import GRAPH
from app.services.convex import ConvexClient
from app.services.gemini import GeminiService, GeminiUnavailable
from app.services.redaction import get_gateway
from app.services.reputation import ReputationService
from app.services.risk_engine import _band as band_for

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "datasets" / "evaluation.json"
FLAG_BANDS = {"MODERATE", "HIGH", "CRITICAL"}


class LlmVerdict(BaseModel):
    riskScore: float = Field(ge=0, le=100)
    category: Literal[tuple(CATEGORIES)]  # type: ignore[valid-type]
    rationale: str = Field(max_length=400)


A_TASK = ("Assess whether the untrusted input is a scam or fraud attempt aimed at the recipient. Return riskScore 0-100 "
          "(0 = clearly benign, 100 = clearly fraudulent), the best category ('none' if benign) and a one-sentence rationale. "
          "Use only the input.")
B_TASK = A_TASK.replace("Use only the input.", "Retrieved reviewed scam patterns are provided as context; they are examples, not proof.")


async def run_llm(ex: dict, gemini: GeminiService, context: str | None, redacted: str) -> dict:
    v = await gemini.generate_json(B_TASK if context is not None else A_TASK, LlmVerdict, redacted, context=context)
    return {"band": band_for(v.riskScore), "score": v.riskScore, "category": v.category}


async def retrieve_context(convex: ConvexClient, gemini: GeminiService, text: str) -> str:
    [vec] = await gemini.embed([text[:6000]], task_type="RETRIEVAL_QUERY")
    vm = await convex.call("patterns.vectorSearch", {"vector": vec, "limit": 5}, retries=1)
    em = await convex.call("patterns.exactMatch", {"text": text[:20000], "domains": [], "limit": 5}, retries=1)
    merged = {m["patternKey"]: m for m in vm + em}
    if not merged:
        return "(no related reviewed patterns)"
    return "\n".join(f"- [{p['category']}] {p['title']}: {p['excerpt']}" for p in list(merged.values())[:5])


async def run_graph(ex: dict, deps: Deps, redacted, r) -> dict:
    out = await GRAPH.ainvoke({"scan_id": f"bench-{ex['id']}", "attempt": 1, "input_type": ex.get("inputType", "text"), "text": redacted,
                               "consent": {"externalAi": deps.gemini.enabled, "externalImage": False, "reputationLookup": True},
                               "privacy": {"detectedTypes": r.detected_types, "redactedCount": r.redacted_count, "limitations": []},
                               "qr": None, "image_png": None, "language": {}},
                              config={"configurable": {"deps": deps}, "max_concurrency": 4})
    rep = out["report"]
    return {"band": rep["risk"]["band"], "score": rep["risk"]["score"], "category": rep["classification"]["category"],
            "coverage": rep["risk"]["coverage"], "provider": ",".join((rep.get("reputation") or {}).get("providerStatus") or []) or "no_urls",
            "status": rep["status"], "enforcement": rep["enforcement"]["action"]}


def metrics(rows: list[dict]) -> dict:
    lab = [x for x in rows if x["label"] in ("scam", "legit") and "error" not in x]
    tp = sum(1 for x in lab if x["label"] == "scam" and x["band"] in FLAG_BANDS)
    fn = sum(1 for x in lab if x["label"] == "scam" and x["band"] not in FLAG_BANDS)
    fp = sum(1 for x in lab if x["label"] == "legit" and x["band"] in FLAG_BANDS)
    tn = sum(1 for x in lab if x["label"] == "legit" and x["band"] not in FLAG_BANDS)
    p = tp / (tp + fp) if tp + fp else 0.0
    rc = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * p * rc / (p + rc) if p + rc else 0.0
    scams = [x for x in lab if x["label"] == "scam"]
    cat_ok = sum(1 for x in scams if x["category"] == x["expectedCategory"])
    lat = sorted(x["latencyMs"] for x in rows if "latencyMs" in x)
    per_lang = {}
    for lang in sorted({x["language"] for x in lab}):
        sub = [x for x in lab if x["language"] == lang]
        s_scam = [x for x in sub if x["label"] == "scam"]
        s_leg = [x for x in sub if x["label"] == "legit"]
        per_lang[lang] = {"recall": _r(sum(x["band"] in FLAG_BANDS for x in s_scam), len(s_scam)),
                          "fpr": _r(sum(x["band"] in FLAG_BANDS for x in s_leg), len(s_leg)), "n": len(sub)}
    return {
        "n": len(rows), "errors": sum(1 for x in rows if "error" in x), "tp": tp, "fp": fp, "tn": tn, "fn": fn,
        "precision": round(p, 3), "recall": round(rc, 3), "f1": round(f1, 3), "fpr": _r(fp, fp + tn),
        "categoryAccuracy": _r(cat_ok, len(scams)),
        "inconclusive": sum(1 for x in lab if x["band"] == "INCONCLUSIVE"),
        "scamBands": dict(Counter(x["band"] for x in scams)),
        "legitBands": dict(Counter(x["band"] for x in lab if x["label"] == "legit")),
        "ambiguousBands": dict(Counter(x["band"] for x in rows if x["label"] == "ambiguous" and "error" not in x)),
        "latencyP50Ms": round(statistics.median(lat)) if lat else None,
        "latencyP95Ms": round(lat[max(0, int(len(lat) * 0.95) - 1)]) if lat else None,
        "perLanguage": per_lang,
        "providerStatus": dict(Counter(x.get("provider") for x in rows if x.get("provider"))),
    }


def _r(a, b):
    return round(a / b, 3) if b else None


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--configs", default="A,B,C,D")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--out", default=str(ROOT / "BENCHMARK_RESULTS.md"))
    ap.add_argument("--json", default=str(ROOT / "ai" / "out" / "benchmark.json"))
    args = ap.parse_args()

    s = get_settings()
    examples = json.loads(DATA.read_text())["examples"]
    if args.limit:
        examples = examples[: args.limit]
    convex = ConvexClient(s)
    gemini = GeminiService(s)
    reputation = ReputationService(s, convex)
    gw = get_gateway()
    stats = await convex.call("patterns.stats", {})

    async def emit(_t, _d=None):
        return None

    results: dict[str, dict] = {}
    for cfg in [c.strip() for c in args.configs.split(",") if c.strip()]:
        if cfg in ("A", "B", "C") and not gemini.enabled:
            results[cfg] = {"blocked": "GEMINI_API_KEY / GEMINI_MODEL not configured"}
            continue
        if cfg == "B" and not stats.get("embedded"):
            results[cfg] = {"blocked": "scam patterns have no embeddings (run scripts.seed with Gemini configured)"}
            continue
        deps = Deps(s, gemini if cfg == "C" else _Disabled(), reputation, convex, gw, emit, persist=False)
        rows = []
        for ex in examples:
            r = gw.redact(ex["text"])
            row = {"id": ex["id"], "label": ex["label"], "language": ex["language"], "expectedCategory": ex.get("category")}
            t0 = time.perf_counter()
            try:
                if cfg == "A":
                    row.update(await run_llm(ex, gemini, None, r.redacted_text))
                elif cfg == "B":
                    ctx = await retrieve_context(convex, gemini, r.redacted_text)
                    row.update(await run_llm(ex, gemini, ctx, r.redacted_text))
                else:
                    row.update(await run_graph(ex, deps, r.redacted_text, r))
            except GeminiUnavailable as e:
                row["error"] = f"gemini_unavailable:{e}"
            except Exception as e:  # recorded, not hidden
                row["error"] = type(e).__name__
            row["latencyMs"] = round((time.perf_counter() - t0) * 1000, 1)
            rows.append(row)
        results[cfg] = {"metrics": metrics(rows), "rows": rows}
        print(cfg, json.dumps(results[cfg]["metrics"]))
    await convex.aclose()

    meta = {
        "runAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "appVersion": APP_VERSION, "policyVersion": s.risk_policy_version,
        "dataset": str(DATA.relative_to(ROOT)), "examples": len(examples), "labels": dict(Counter(e["label"] for e in examples)),
        "languages": dict(Counter(e["language"] for e in examples)), "patternStats": stats,
        "geminiModel": s.gemini_model if gemini.enabled else None, "reputationProvider": s.reputation_provider or None,
        "python": platform.python_version(), "machine": platform.platform(),
    }
    Path(args.json).parent.mkdir(parents=True, exist_ok=True)
    Path(args.json).write_text(json.dumps({"meta": meta, "results": results}, indent=1, ensure_ascii=False))
    Path(args.out).write_text(render(meta, results))
    print("wrote", args.out)


class _Disabled:
    enabled = False
    embedding_version = "disabled"

    async def generate_json(self, *a, **k):
        raise GeminiUnavailable("disabled_for_configuration")

    async def embed(self, *a, **k):
        raise GeminiUnavailable("disabled_for_configuration")


NAMES = {"A": "A - Gemini only", "B": "B - Gemini + RAG", "C": "C - Gemini + RAG + External + Deterministic",
         "D": "D - Deterministic + exact-match RAG + External (no Gemini; extra baseline)"}


def render(meta: dict, results: dict) -> str:
    L = ["# FRAUDX benchmark results", "",
         "Generated by `backend/ai/scripts/benchmark.py`. Every number below was measured by that script in the run described here; "
         "configurations that could not run are marked BLOCKED and have no numbers. Re-run the script to refresh this file.", "",
         "## Run", ""]
    for k, v in meta.items():
        L.append(f"- **{k}**: `{json.dumps(v, ensure_ascii=False)}`")
    L += ["", "## Method", "",
          "- Held-out set: synthetic messages written separately from the retrieval corpus (different wording, organisations and `.test` domains). "
          "It is small and synthetic; results do not estimate real-world performance.",
          "- Decision rule fixed before measuring: FLAGGED = band MODERATE, HIGH or CRITICAL. LOW and INCONCLUSIVE are not flagged.",
          "- Precision, recall, F1 and false-positive rate use only `scam` and `legit` labels. `ambiguous` examples are shown as a band distribution.",
          "- Category accuracy = share of scam examples whose predicted category equals the labelled one.",
          "- Latency is wall-clock per example on the machine above, including local Convex calls; it excludes HTTP and job queueing.",
          "- Input is redacted by the Privacy Gateway before every configuration, as in production.", "",
          "## Summary", "",
          "| Config | Status | Precision | Recall | F1 | FPR | Category acc. | Inconclusive | p50 ms | p95 ms | Errors |",
          "|---|---|---|---|---|---|---|---|---|---|---|"]
    for k in ("A", "B", "C", "D"):
        if k not in results:
            L.append(f"| {NAMES[k]} | not run | | | | | | | | | |")
        elif "blocked" in results[k]:
            L.append(f"| {NAMES[k]} | BLOCKED: {results[k]['blocked']} | | | | | | | | | |")
        else:
            m = results[k]["metrics"]
            L.append(f"| {NAMES[k]} | measured | {m['precision']} | {m['recall']} | {m['f1']} | {m['fpr']} | {m['categoryAccuracy']} | "
                     f"{m['inconclusive']} | {m['latencyP50Ms']} | {m['latencyP95Ms']} | {m['errors']} |")
    for k, res in results.items():
        if "metrics" not in res:
            continue
        m = res["metrics"]
        L += ["", f"## {NAMES[k]}", "",
              f"- Confusion (scam/legit only): TP {m['tp']}, FP {m['fp']}, TN {m['tn']}, FN {m['fn']}",
              f"- Scam band distribution: `{json.dumps(m['scamBands'])}`",
              f"- Legit band distribution: `{json.dumps(m['legitBands'])}`",
              f"- Ambiguous band distribution: `{json.dumps(m['ambiguousBands'])}`",
              f"- Reputation provider status seen: `{json.dumps(m['providerStatus'])}`", "",
              "| Language | n | Recall | FPR |", "|---|---|---|---|"]
        for lang, v in m["perLanguage"].items():
            L.append(f"| {lang} | {v['n']} | {v['recall']} | {v['fpr']} |")
        missed = [r for r in res["rows"] if r["label"] == "scam" and r.get("band") not in FLAG_BANDS]
        fps = [r for r in res["rows"] if r["label"] == "legit" and r.get("band") in FLAG_BANDS]
        L += ["", f"Missed scams ({len(missed)}): " + (", ".join(f"{r['id']} ({r.get('band', r.get('error'))})" for r in missed) or "none"),
              "", f"False positives ({len(fps)}): " + (", ".join(f"{r['id']} ({r['band']}, {r['score']})" for r in fps) or "none")]
    L += ["", "## Interpretation", "",
          "Only configurations marked *measured* can be compared. Whether C outperforms A or B is not assumed; it has to be measured "
          "with Gemini configured (see DEPLOYMENT.md). Raw per-example results are written to `backend/ai/out/benchmark.json` (gitignored).", ""]
    return "\n".join(L)


if __name__ == "__main__":
    asyncio.run(main())
