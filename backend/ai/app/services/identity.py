"""Digital identity *consistency* analysis (not KYC, not identity verification).

Compares a claimed organisation with sender and linked domains, using only the
reviewed official-domain reference list. Without a reference for the claimed
organisation the result is INSUFFICIENT_EVIDENCE.
"""
from __future__ import annotations

import re

from app.models.findings import Finding
from app.services.url_analysis import _extract, is_official, official_domains

FREE_EMAIL = {"gmail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "rediffmail.com", "proton.me", "protonmail.com", "icloud.com", "aol.com", "ymail.com", "zoho.com"}
_EMAIL_DOMAIN = re.compile(r"\[EMAIL_REDACTED\]@([a-z0-9.\-]+\.[a-z]{2,})", re.I)
_FROM_LINE = re.compile(r"(?im)^\s*(?:from|sender)\s*:\s*.*?@([a-z0-9.\-]+\.[a-z]{2,})")


def claimed_organizations(text: str) -> list[dict]:
    """Organisations named in the text that appear in the reviewed reference (observed facts)."""
    low = text.lower()
    seen, out = set(), []
    for alias, org in official_domains()["alias_to_org"].items():
        if len(alias) <= 3:
            hit = re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", low)
        else:
            hit = re.search(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", low)
        if hit and org["organization"] not in seen:
            seen.add(org["organization"])
            out.append({"organization": org["organization"], "matchedText": text[hit.start():hit.end()], "officialDomains": org["domains"]})
    return out


def sender_domains(text: str) -> list[str]:
    found = [m.group(1).lower() for m in _FROM_LINE.finditer(text)] + [m.group(1).lower() for m in _EMAIL_DOMAIN.finditer(text)]
    return list(dict.fromkeys(found))[:5]


def _registrable(d: str) -> str:
    ext = _extract(d)
    rd = ext.top_domain_under_public_suffix if hasattr(ext, "top_domain_under_public_suffix") else ext.registered_domain
    return (rd or d).lower()


def analyze_identity(text: str, linked_domains: list[str], extra_claims: list[str] | None = None) -> dict:
    claims = claimed_organizations(text)
    for c in extra_claims or []:
        org = official_domains()["alias_to_org"].get(c.strip().lower())
        if org and org["organization"] not in {x["organization"] for x in claims}:
            claims.append({"organization": org["organization"], "matchedText": c, "officialDomains": org["domains"]})
    senders = sender_domains(text)
    linked = [_registrable(d) for d in linked_domains]
    findings: list[Finding] = []
    checks = []

    if not claims:
        status = "INSUFFICIENT_EVIDENCE"
        unref = [d for d in senders if d in FREE_EMAIL]
        return {"status": status, "claimedOrganizations": [], "senderDomains": senders, "linkedDomains": linked,
                "checks": [], "findings": findings,
                "note": "No organisation with a reviewed official-domain reference was named." + (" Sender uses a free email provider." if unref else "")}

    any_mismatch = any_match = False
    for c in claims:
        official = [d.lower() for d in c["officialDomains"]]
        for d in senders:
            if d in FREE_EMAIL:
                any_mismatch = True
                excerpt = f"@{d}"
                findings.append(Finding(
                    findingId=Finding.make_id("domain_identity", "free_email_for_org_claim", f"{c['organization']}|{d}"),
                    agent="domain_identity", indicatorType="free_email_for_org_claim", evidenceGroup="identity", severity=0.55,
                    excerpt=excerpt if excerpt in text else None, independenceGroup="id_sender",
                    origin="deterministic", sourceRef="reference:fraudx-curated-official-domains-v1",
                    explanation=f"Claims to be {c['organization']} but writes from a free email provider ({d})."))
                checks.append({"organization": c["organization"], "domain": d, "role": "sender", "result": "free_email"})
            elif is_official(d) and _registrable(d) in {_registrable(o) for o in official}:
                any_match = True
                checks.append({"organization": c["organization"], "domain": d, "role": "sender", "result": "matches_official"})
            else:
                any_mismatch = True
                findings.append(Finding(
                    findingId=Finding.make_id("domain_identity", "sender_domain_mismatch", f"{c['organization']}|{d}"),
                    agent="domain_identity", indicatorType="sender_domain_mismatch", evidenceGroup="identity", severity=0.7,
                    excerpt=f"@{d}" if f"@{d}" in text.lower() else None, independenceGroup="id_sender",
                    origin="deterministic", sourceRef="reference:fraudx-curated-official-domains-v1",
                    explanation=f"Claims to be {c['organization']} (official: {', '.join(official)}) but the sender domain is {d}."))
                checks.append({"organization": c["organization"], "domain": d, "role": "sender", "result": "mismatch"})
        for d in linked:
            if d in {_registrable(o) for o in official}:
                any_match = True
                checks.append({"organization": c["organization"], "domain": d, "role": "link", "result": "matches_official"})
            elif is_official(d):
                # Link to some other reviewed official site (e.g. a government portal): neutral.
                checks.append({"organization": c["organization"], "domain": d, "role": "link", "result": "other_official"})
            else:
                any_mismatch = True
                findings.append(Finding(
                    findingId=Finding.make_id("domain_identity", "linked_domain_mismatch", f"{c['organization']}|{d}"),
                    agent="domain_identity", indicatorType="linked_domain_mismatch", evidenceGroup="identity", severity=0.7,
                    excerpt=d if d in text.lower() else None, independenceGroup="id_link",
                    origin="deterministic", sourceRef="reference:fraudx-curated-official-domains-v1",
                    explanation=f"Claims to be {c['organization']} but links to {d}, which is not one of its reviewed official domains."))
                checks.append({"organization": c["organization"], "domain": d, "role": "link", "result": "mismatch"})

    if any_mismatch:
        status = "MISMATCH_DETECTED"
    elif any_match:
        status = "CONSISTENT"
    else:
        status = "INSUFFICIENT_EVIDENCE"
    return {"status": status, "claimedOrganizations": [{k: c[k] for k in ("organization", "matchedText", "officialDomains")} for c in claims],
            "senderDomains": senders, "linkedDomains": linked, "checks": checks, "findings": findings,
            "note": "Consistency with reviewed official-domain references only. This is not identity verification or KYC."}
