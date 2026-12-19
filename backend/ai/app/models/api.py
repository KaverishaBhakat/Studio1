"""Request/response schemas for the public API."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

InputType = Literal["text", "sms", "whatsapp", "email", "url", "screenshot", "qr", "job_offer", "recruitment", "financial_request", "phishing"]
Lang = Literal["en", "hi", "bn"]


class Consent(BaseModel):
    externalAi: bool = Field(False, description="Allow redacted text to be sent to Google Gemini")
    externalImage: bool = Field(False, description="Allow the metadata-stripped screenshot to be sent to Gemini (sensitive regions cannot be masked locally)")
    reputationLookup: bool = Field(True, description="Allow URLs to be checked with the configured reputation provider")


class ScanCreate(BaseModel):
    inputType: InputType
    text: str = Field("", max_length=20_000)
    consent: Consent = Field(default_factory=Consent)
    preferredLanguage: Lang | None = None


class ScanCreated(BaseModel):
    scanId: str
    status: str
    privacy: dict
    qr: dict | None = None


class UrlCheckRequest(BaseModel):
    url: str = Field(..., max_length=2048)
    requestId: str = Field(..., min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_\-]+$")


class Evidence(BaseModel):
    evidenceId: str
    kind: Literal["provider", "reviewed_indicator", "url_structure"]
    source: str
    verdict: str | None = None
    detail: str
    observedAt: int
    expiresAt: int | None = None
    synthetic: bool = False


class UrlCheckResponse(BaseModel):
    requestId: str
    verdict: Literal["VERIFIED_MALICIOUS", "SUSPICIOUS", "NO_THREAT_DETECTED", "UNKNOWN"]
    enforcement: dict
    evidenceIds: list[str]
    evidence: list[Evidence]
    normalizedUrl: str | None
    checkedAt: int
    expiresAt: int
    policyVersion: str
    providerStatus: str
    latencyMs: int
    notice: str


class ExtensionSessionRequest(BaseModel):
    label: str | None = Field(None, max_length=60)
    scopes: list[Literal["url:check", "feed:read", "scan:create"]] = Field(default_factory=lambda: ["url:check", "feed:read", "scan:create"])


class RevokeRequest(BaseModel):
    sessionId: str | None = Field(None, max_length=64)


class PatternSearch(BaseModel):
    text: str = Field(..., min_length=3, max_length=5000)
    category: str | None = Field(None, max_length=40)
    limit: int = Field(8, ge=1, le=16)
    consent: Consent = Field(default_factory=Consent)


class PrivacyRequest(BaseModel):
    text: str = Field(..., max_length=20_000)


class IdentityRequest(BaseModel):
    text: str = Field("", max_length=10_000)
    claimedOrganization: str | None = Field(None, max_length=100)
    senderEmail: str | None = Field(None, max_length=254)
    links: list[str] = Field(default_factory=list, max_length=10)


class TimelineEntry(BaseModel):
    at: int
    description: str = Field(..., max_length=500)


Scenario = Literal["message_received", "link_clicked", "credentials_shared", "otp_shared", "payment_made", "account_compromised", "personal_info_exposed"]


class IncidentCreate(BaseModel):
    scanId: str | None = None
    scenarios: list[Scenario] = Field(default_factory=lambda: ["message_received"], max_length=7)
    language: Lang | None = None
    timeline: list[TimelineEntry] = Field(default_factory=list, max_length=50)


class IncidentPatch(BaseModel):
    scenarios: list[Scenario] | None = None
    language: Lang | None = None
    timeline: list[TimelineEntry] | None = None
    status: Literal["open", "resolved"] | None = None


class IncidentExport(BaseModel):
    incidentId: str


class ReviewDecision(BaseModel):
    decision: Literal["approve", "reject", "revoke", "remove"]
    notes: str | None = Field(None, max_length=500)
