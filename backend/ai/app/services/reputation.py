"""URL reputation through approved threat-intelligence APIs.

Providers are only asked about a URL; the backend never fetches the URL itself.
"No record" is reported as NO_THREAT_DETECTED (provider answered, nothing
listed) or UNKNOWN (no answer), never as "safe".

Provider terms (checked 2026-12-18):
- Google Safe Browsing v4 Lookup API: non-commercial use only (commercial use
  requires Google Web Risk). Warnings must not present a page as certainly
  unsafe, and listed data must be no older than 30 minutes.
- VirusTotal Public API: non-commercial use only; 4 requests/minute, 500/day.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import time
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from typing import Literal

import httpx

from app.config import Settings
from app.services.url_analysis import UrlFacts

logger = logging.getLogger("fraudx.reputation")

Verdict = Literal["VERIFIED_MALICIOUS", "SUSPICIOUS", "NO_THREAT_DETECTED", "UNKNOWN"]
SB_MAX_FRESHNESS_SECONDS = 1800


@dataclass
class ProviderResult:
    provider: str
    verdict: Verdict
    status: Literal["ok", "unavailable", "rate_limited", "not_configured"]
    observedAt: int
    detail: dict = field(default_factory=dict)
    cacheTtlSeconds: int = 0
    attribution: str | None = None
    displayNotice: str | None = None


class ReputationProvider(ABC):
    name: str

    @abstractmethod
    async def check_url(self, url: str) -> ProviderResult: ...


class GoogleSafeBrowsing(ReputationProvider):
    name = "google_safe_browsing"
    ENDPOINT = "https://safebrowsing.googleapis.com/v4/threatMatches:find"

    def __init__(self, api_key: str, http: httpx.AsyncClient) -> None:
        self._key = api_key
        self._http = http

    async def check_url(self, url: str) -> ProviderResult:
        body = {
            "client": {"clientId": "noxis", "clientVersion": "0.1.0"},
            "threatInfo": {
                "threatTypes": ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
                "platformTypes": ["ANY_PLATFORM"],
                "threatEntryTypes": ["URL"],
                "threatEntries": [{"url": url}],
            },
        }
        now = int(time.time() * 1000)
        res = await self._http.post(self.ENDPOINT, params={"key": self._key}, json=body)
        if res.status_code == 429:
            return ProviderResult(self.name, "UNKNOWN", "rate_limited", now)
        res.raise_for_status()
        matches = res.json().get("matches", [])
        attribution = "Advisory provided by Google"
        if not matches:
            return ProviderResult(self.name, "NO_THREAT_DETECTED", "ok", now, {"matches": 0}, SB_MAX_FRESHNESS_SECONDS, attribution,
                                  "Google Safe Browsing has no listing for this URL. This does not mean the site is safe.")
        types = sorted({m.get("threatType", "UNKNOWN") for m in matches})
        ttl = min(SB_MAX_FRESHNESS_SECONDS, min(_parse_duration(m.get("cacheDuration", "300s")) for m in matches))
        return ProviderResult(self.name, "VERIFIED_MALICIOUS", "ok", now, {"threatTypes": types, "matches": len(matches)}, ttl, attribution,
                              "This page may be harmful: Google Safe Browsing lists it as suspected " + ", ".join(t.lower().replace("_", " ") for t in types) + ".")


class VirusTotal(ReputationProvider):
    """Looks up VirusTotal's existing report for a URL. Never submits URLs for scanning."""

    name = "virustotal"

    def __init__(self, api_key: str, http: httpx.AsyncClient) -> None:
        self._key = api_key
        self._http = http

    async def check_url(self, url: str) -> ProviderResult:
        url_id = base64.urlsafe_b64encode(url.encode()).decode().rstrip("=")
        now = int(time.time() * 1000)
        res = await self._http.get(f"https://www.virustotal.com/api/v3/urls/{url_id}", headers={"x-apikey": self._key})
        if res.status_code == 404:
            return ProviderResult(self.name, "UNKNOWN", "ok", now, {"reason": "no_report"}, 600, "VirusTotal",
                                  "VirusTotal has no report for this URL.")
        if res.status_code == 429:
            return ProviderResult(self.name, "UNKNOWN", "rate_limited", now)
        res.raise_for_status()
        attrs = res.json().get("data", {}).get("attributes", {})
        stats = attrs.get("last_analysis_stats", {})
        mal, sus = int(stats.get("malicious", 0)), int(stats.get("suspicious", 0))
        if mal >= 3:
            verdict: Verdict = "VERIFIED_MALICIOUS"
        elif mal >= 1 or sus >= 2:
            verdict = "SUSPICIOUS"
        else:
            verdict = "NO_THREAT_DETECTED"
        detail = {"stats": {k: int(v) for k, v in stats.items()}, "lastAnalysisDate": attrs.get("last_analysis_date")}
        return ProviderResult(self.name, verdict, "ok", now, detail, 1800, "VirusTotal",
                              f"{mal} security vendors flagged this URL as malicious and {sus} as suspicious on VirusTotal.")


def _parse_duration(s: str) -> int:
    try:
        return max(1, int(float(s.rstrip("s"))))
    except ValueError:
        return 300


def cache_key(url: str) -> str:
    return "url:" + hashlib.sha256(url.encode()).hexdigest()


class QuotaLimiter:
    """In-process sliding-window quota (per minute and per day) for a rate-limited provider such as VirusTotal."""

    def __init__(self, per_minute: int, per_day: int) -> None:
        self.per_minute, self.per_day = per_minute, per_day
        self._minute: list[float] = []
        self._day: list[float] = []

    def try_acquire(self, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        self._minute = [t for t in self._minute if now - t < 60]
        self._day = [t for t in self._day if now - t < 86400]
        if len(self._minute) >= self.per_minute or len(self._day) >= self.per_day:
            return False
        self._minute.append(now)
        self._day.append(now)
        return True


_VERDICT_ORDER = {"VERIFIED_MALICIOUS": 3, "SUSPICIOUS": 2, "NO_THREAT_DETECTED": 1, "UNKNOWN": 0}


class ReputationService:
    def __init__(self, settings: Settings, convex, http: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._convex = convex
        self._http = http or httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0))
        self.provider: ReputationProvider | None = None
        if settings.reputation_provider == "google_safe_browsing":
            self.provider = GoogleSafeBrowsing(settings.google_safe_browsing_api_key, self._http)
        elif settings.reputation_provider == "virustotal":
            self.provider = VirusTotal(settings.virustotal_api_key, self._http)
        self.secondary: ReputationProvider | None = None
        if settings.reputation_secondary_provider == "virustotal":
            self.secondary = VirusTotal(settings.virustotal_api_key, self._http)
        self._vt_quota = QuotaLimiter(settings.virustotal_requests_per_minute, settings.virustotal_requests_per_day)
        self._inflight: dict[str, asyncio.Future] = {}

    async def aclose(self) -> None:
        await self._http.aclose()

    async def check(self, facts: UrlFacts, timeout: float, deep: bool = False) -> dict:
        """Returns {verdict, status, sources[], cached}. Never raises for provider failures.

        deep=True (full investigations only) also consults the secondary provider, subject to its quota.
        """
        if not deep or self.secondary is None or not facts.eligible_for_lookup:
            return await self._check_one(self.provider, facts, timeout)
        primary, secondary = await asyncio.gather(
            self._check_one(self.provider, facts, timeout),
            self._check_one(self.secondary, facts, timeout, quota=self._vt_quota),
        )
        if self.provider is None:
            return secondary
        results = [r for r in (primary, secondary) if r["status"] == "ok"] or [primary]
        verdict = max((r["verdict"] for r in results), key=lambda v: _VERDICT_ORDER.get(v, 0))
        return {**primary, "verdict": verdict, "status": "ok" if any(r["status"] == "ok" for r in (primary, secondary)) else primary["status"],
                "sources": primary["sources"] + secondary["sources"], "cached": primary.get("cached", False) and secondary.get("cached", False)}

    async def _check_one(self, provider: "ReputationProvider | None", facts: UrlFacts, timeout: float,
                         quota: "QuotaLimiter | None" = None) -> dict:
        key = cache_key(facts.normalized) if provider is self.provider else f"{provider.name}:" + cache_key(facts.normalized) if provider else ""
        if key and key in self._inflight:  # dedupe concurrent identical lookups
            return await asyncio.shield(self._inflight[key])
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        if key:
            self._inflight[key] = fut
        try:
            res = await self._check_uncached(provider, facts, timeout, key, quota)
            fut.set_result(res)
            return res
        except BaseException as e:
            fut.set_exception(e)
            fut.exception()  # mark retrieved
            raise
        finally:
            if key:
                self._inflight.pop(key, None)

    async def _check_uncached(self, provider, facts: UrlFacts, timeout: float, key: str, quota) -> dict:
        if not facts.eligible_for_lookup:
            return {"verdict": "UNKNOWN", "status": "ineligible", "reason": facts.ineligible_reason, "sources": [], "cached": False}
        if provider is None:
            return {"verdict": "UNKNOWN", "status": "not_configured", "sources": [], "cached": False}
        now = int(time.time() * 1000)
        try:
            cached = await asyncio.wait_for(self._convex.call("threats.cacheGet", {"key": key, "now": now}, retries=0), timeout=min(0.6, timeout))
        except Exception:
            cached = None
        if cached:
            return {"verdict": cached["verdict"], "status": "ok", "sources": cached["sources"], "cached": True,
                    "checkedAt": cached["checkedAt"], "expiresAt": cached["expiresAt"]}
        if quota is not None and not quota.try_acquire():
            result = ProviderResult(provider.name, "UNKNOWN", "rate_limited", now, {"reason": "local_quota"})
            return {"verdict": "UNKNOWN", "status": "rate_limited", "sources": [{**asdict(result), "expiresAt": now}], "cached": False,
                    "checkedAt": now, "expiresAt": now}
        try:
            result = await asyncio.wait_for(provider.check_url(facts.normalized), timeout=timeout)
        except asyncio.TimeoutError:
            result = ProviderResult(provider.name, "UNKNOWN", "unavailable", now, {"reason": "timeout"})
        except httpx.HTTPStatusError as e:
            code = e.response.status_code
            logger.warning("reputation provider http error: %s %s", provider.name, code)
            status = "rate_limited" if code == 429 else "unavailable"
            result = ProviderResult(provider.name, "UNKNOWN", status, now, {"reason": "invalid_credentials" if code in (401, 403) else f"http_{code}"})
        except Exception as e:
            logger.warning("reputation provider error: %s", type(e).__name__)
            result = ProviderResult(provider.name, "UNKNOWN", "unavailable", now, {"reason": type(e).__name__})
        source = asdict(result)
        expires = result.observedAt + result.cacheTtlSeconds * 1000
        source["expiresAt"] = expires
        if result.status == "ok" and result.cacheTtlSeconds > 0:
            ttl = min(result.cacheTtlSeconds, self._s.reputation_cache_ttl_seconds, SB_MAX_FRESHNESS_SECONDS)
            source["expiresAt"] = expires = result.observedAt + ttl * 1000
            asyncio.create_task(self._store(key, result.verdict, source, result.observedAt, expires))
        return {"verdict": result.verdict, "status": result.status, "sources": [source], "cached": False,
                "checkedAt": result.observedAt, "expiresAt": expires}

    async def _store(self, key: str, verdict: str, source: dict, checked: int, expires: int) -> None:
        try:
            await self._convex.call("threats.cachePut", {"key": key, "verdict": verdict, "sources": [source], "checkedAt": checked, "expiresAt": expires}, retries=0)
        except Exception:
            logger.info("reputation cache write skipped")
