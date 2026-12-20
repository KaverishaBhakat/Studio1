"""Application settings, validated at startup."""
from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

APP_VERSION = "0.1.0"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "NOXIS"
    app_env: Literal["development", "test", "production"] = "development"
    app_port: int = 8000
    log_level: str = "INFO"

    convex_url: str = Field(..., description="Convex deployment URL (queries/mutations, JWT issuer base)")
    convex_site_url: str = Field(..., description="Convex HTTP actions URL")

    gemini_api_key: str = ""
    gemini_model: str = ""
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dimensions: int = 768
    gemini_timeout_seconds: float = 20.0
    gemini_max_concurrency: int = 4

    geniffy_api_key: str = ""
    geniffy_timeout_seconds: float = 15.0

    reputation_provider: Literal["", "google_safe_browsing", "virustotal"] = ""
    google_safe_browsing_api_key: str = ""
    virustotal_api_key: str = ""
    reputation_cache_ttl_seconds: int = 1800
    # Optional second opinion used only for full investigations (never per-navigation checks).
    reputation_secondary_provider: Literal["", "virustotal"] = ""
    virustotal_requests_per_minute: int = 4
    virustotal_requests_per_day: int = 500

    internal_signing_secret: str = Field(..., min_length=32)
    internal_request_max_age_seconds: int = 300

    extension_token_secret: str = Field(..., min_length=32)
    extension_token_ttl_seconds: int = 900

    frontend_url: str = "http://localhost:3000"
    backend_url: str = "http://localhost:8000"
    allowed_origins: str = ""

    risk_policy_version: str = "1.1"
    min_evidence_coverage: float = 0.5

    rag_top_k: int = 8
    campaign_similarity_threshold: float = 0.82

    url_check_timeout_seconds: float = 2.0
    max_upload_size_mb: int = 5
    max_image_pixels: int = 25_000_000
    max_concurrent_jobs: int = 4
    agent_timeout_seconds: float = 30.0

    raw_upload_retention_hours: int = 24
    scan_retention_days: int = 30

    @field_validator("convex_url", "convex_site_url", "backend_url", "frontend_url")
    @classmethod
    def _strip_slash(cls, v: str) -> str:
        return v.rstrip("/")

    @model_validator(mode="after")
    def _check(self) -> "Settings":
        if self.reputation_provider == "google_safe_browsing" and not self.google_safe_browsing_api_key:
            raise ValueError("REPUTATION_PROVIDER=google_safe_browsing requires GOOGLE_SAFE_BROWSING_API_KEY")
        if self.reputation_provider == "virustotal" and not self.virustotal_api_key:
            raise ValueError("REPUTATION_PROVIDER=virustotal requires VIRUSTOTAL_API_KEY")
        if self.reputation_secondary_provider == "virustotal" and not self.virustotal_api_key:
            raise ValueError("REPUTATION_SECONDARY_PROVIDER=virustotal requires VIRUSTOTAL_API_KEY")
        if self.reputation_secondary_provider and self.reputation_secondary_provider == self.reputation_provider:
            raise ValueError("REPUTATION_SECONDARY_PROVIDER must differ from REPUTATION_PROVIDER")
        if self.gemini_api_key and not self.gemini_model:
            raise ValueError("GEMINI_API_KEY is set but GEMINI_MODEL is empty")
        if self.internal_signing_secret == self.extension_token_secret:
            raise ValueError("INTERNAL_SIGNING_SECRET and EXTENSION_TOKEN_SECRET must differ")
        if not 0 < self.min_evidence_coverage <= 1:
            raise ValueError("MIN_EVIDENCE_COVERAGE must be in (0, 1]")
        return self

    @property
    def gemini_enabled(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_model)

    @property
    def geniffy_enabled(self) -> bool:
        return bool(self.geniffy_api_key.strip())

    @property
    def cors_origins(self) -> list[str]:
        origins = [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]
        return origins or [self.frontend_url]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
