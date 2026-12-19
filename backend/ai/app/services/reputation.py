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
            "client": {"clientId": "fraudx", "clientVersion": "0.1.0"},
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

    async def aclose(self) -> None:
        await self._http.aclose()

    async def check(self, facts: UrlFacts, timeout: float) -> dict:
        """Returns {verdict, status, sources[], cached}. Never raises for provider failures."""
        if not facts.eligible_for_lookup:
            return {"verdict": "UNKNOWN", "status": "ineligible", "reason": facts.ineligible_reason, "sources": [], "cached": False}
        if self.provider is None:
            return {"verdict": "UNKNOWN", "status": "not_configured", "sources": [], "cached": False}
        key = cache_key(facts.normalized)
        now = int(time.time() * 1000)
        try:
            cached = await asyncio.wait_for(self._convex.call("threats.cacheGet", {"key": key, "now": now}, retries=0), timeout=min(0.6, timeout))
        except Exception:
            cached = None
        if cached:
            return {"verdict": cached["verdict"], "status": "ok", "sources": cached["sources"], "cached": True,
                    "checkedAt": cached["checkedAt"], "expiresAt": cached["expiresAt"]}
        try:
            result = await asyncio.wait_for(self.provider.check_url(facts.normalized), timeout=timeout)
        except asyncio.TimeoutError:
            result = ProviderResult(self.provider.name, "UNKNOWN", "unavailable", now, {"reason": "timeout"})
        except Exception as e:
            logger.warning("reputation provider error: %s", type(e).__name__)
            result = ProviderResult(self.provider.name, "UNKNOWN", "unavailable", now, {"reason": type(e).__name__})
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
