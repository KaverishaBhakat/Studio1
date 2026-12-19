"""Test doubles (MOCKS). Nothing here talks to a real service."""
from __future__ import annotations

from app.services.gemini import GeminiUnavailable


class FakeGemini:
    """Returns scripted structured outputs keyed by schema name, or raises GeminiUnavailable."""

    def __init__(self, outputs: dict | None = None, fail: bool = False, embedding_version: str = "fake:768") -> None:
        self.outputs = outputs or {}
        self.fail = fail
        self.calls: list[str] = []
        self.embedding_version = embedding_version

    @property
    def enabled(self) -> bool:
        return True

    async def generate_json(self, task, schema, untrusted_text, context=None, image_png=None, temperature=0.1):
        self.calls.append(schema.__name__)
        if self.fail:
            raise GeminiUnavailable("simulated_outage")
        out = self.outputs.get(schema.__name__)
        if callable(out):
            out = out(untrusted_text, len([c for c in self.calls if c == schema.__name__]))
        if out is None:
            raise GeminiUnavailable("no_scripted_output")
        return schema.model_validate(out)

    async def embed(self, texts, task_type="RETRIEVAL_QUERY"):
        if self.fail:
            raise GeminiUnavailable("simulated_outage")
        return [[1.0] + [0.0] * 767 for _ in texts]


class DisabledGemini:
    enabled = False
    embedding_version = "none"

    async def generate_json(self, *a, **k):
        raise GeminiUnavailable("not_configured")

    async def embed(self, *a, **k):
        raise GeminiUnavailable("not_configured")


class FakeReputation:
    def __init__(self, verdict: str = "UNKNOWN", status: str = "not_configured") -> None:
        self.verdict, self.status = verdict, status

    async def check(self, facts, timeout, deep=False):
        if self.status != "ok":
            return {"verdict": "UNKNOWN", "status": self.status, "sources": [], "cached": False}
        return {"verdict": self.verdict, "status": "ok", "cached": False, "checkedAt": 1, "expiresAt": 2,
                "sources": [{"provider": "fake_provider", "verdict": self.verdict, "status": "ok", "observedAt": 1, "expiresAt": 2,
                             "detail": {}, "cacheTtlSeconds": 60, "attribution": "Fake", "displayNotice": f"fake says {self.verdict}"}]}


class FakeConvex:
    """Answers the retrieval/indicator ops the graph uses."""

    def __init__(self, patterns: list[dict] | None = None, indicators: list[dict] | None = None) -> None:
        self.patterns = patterns or []
        self.indicators = indicators or []
        self.calls: list[tuple[str, dict]] = []

    async def call(self, op, args=None, retries=2):
        self.calls.append((op, args or {}))
        if op == "threats.lookup":
            return [i for i in self.indicators if i["target"] in args["targets"]]
        if op == "patterns.exactMatch":
            return [p for p in self.patterns if p["matchType"].startswith("exact")]
        if op == "patterns.vectorSearch":
            return [p for p in self.patterns if p["matchType"] == "vector"]
        if op == "campaigns.recordScan":
            return None
        if op == "campaigns.forScan":
            return {"campaigns": [], "candidateLinks": []}
        raise AssertionError(f"unexpected op {op}")

    async def event(self, op, args, retries=3):
        self.calls.append((op, args))
        return {"accepted": True}
