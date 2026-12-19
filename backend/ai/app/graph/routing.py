"""Conditional routing after extraction. Returns the agents to run in parallel."""
from __future__ import annotations

from app.graph.state import InvestigationState

ALL_AGENTS = ["social_engineering", "financial", "domain_identity", "reputation", "site_inspection", "privacy_guardian", "retrieval"]
IDENTITY_TYPES = {"url", "email", "recruitment", "job_offer", "phishing"}


def plan_route(state: InvestigationState) -> list[str]:
    facts = state.get("extraction", {}).get("facts", {})
    has_text = bool(state.get("text", "").strip())
    has_urls = bool(facts.get("urls"))
    route = ["privacy_guardian"]
    if has_text or facts.get("qrPayloadTypes"):
        route += ["social_engineering", "financial", "retrieval"]
    if has_urls or facts.get("claimedOrganizations") or facts.get("senderDomains") or state.get("input_type") in IDENTITY_TYPES:
        route.append("domain_identity")
    if has_urls:
        route += ["reputation", "site_inspection"]
    return [a for a in ALL_AGENTS if a in route]


def applicable_groups(state: InvestigationState, route: list[str]) -> set[str]:
    groups = set()
    if "reputation" in route:
        groups.add("url_reputation")
    if "domain_identity" in route:
        groups.add("identity")
    if "site_inspection" in route:
        groups.add("site_content")
    if "social_engineering" in route:
        groups.add("social_engineering")
    if "financial" in route:
        groups.add("financial")
    if "retrieval" in route:
        groups.add("scam_patterns")
    return groups
