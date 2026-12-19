from app.models.findings import AgentResult, Finding
from app.services.risk_engine import RiskInput, calculate, dedupe_findings, enforcement


def f(group, sev, indep, fid=None, verification="observed", origin="deterministic"):
    return Finding(findingId=fid or f"f_{group[:4]}{indep[:4]}{int(sev*100):03d}".ljust(14, "0")[:14], agent="t", indicatorType="x",
                   evidenceGroup=group, severity=sev, independenceGroup=indep, origin=origin, verification=verification, explanation="e")


def cov(**groups):
    return [AgentResult(agent="a", state="success", coverage=groups)]


ALL = {"url_reputation", "identity", "social_engineering", "financial", "scam_patterns"}


def test_correlated_findings_count_once():
    one = calculate(RiskInput([f("social_engineering", 0.6, "se_urgency", "f_a")], cov(social_engineering=1.0), {"social_engineering"}), "1.0", 0.5)
    two = calculate(RiskInput([f("social_engineering", 0.6, "se_urgency", "f_a"), f("social_engineering", 0.5, "se_urgency", "f_b")],
                              cov(social_engineering=1.0), {"social_engineering"}), "1.0", 0.5)
    assert one["rawScore"] == two["rawScore"]


def test_independent_findings_combine():
    r = calculate(RiskInput([f("social_engineering", 0.5, "a", "f_a"), f("social_engineering", 0.5, "b", "f_b")], cov(social_engineering=1.0),
                            {"social_engineering"}), "1.0", 0.5)
    assert r["contributions"][0]["strength"] == 0.75


def test_inconclusive_when_coverage_low_and_no_strong_evidence():
    r = calculate(RiskInput([], cov(social_engineering=0.6), ALL), "1.0", 0.5)
    assert r["band"] == "INCONCLUSIVE" and r["score"] is None


def test_low_requires_coverage():
    r = calculate(RiskInput([], cov(url_reputation=1, identity=1, social_engineering=1, financial=1, scam_patterns=1), ALL), "1.0", 0.5)
    assert r["band"] == "LOW" and r["score"] == 0


def test_verified_malicious_floor_and_block():
    fs = [f("url_reputation", 1.0, "rep_provider", "f_v", verification="verified", origin="provider")]
    # 35 / (35 + 20 + 15) = 50 before the floor: the floor must lift it to 80.
    r = calculate(RiskInput(fs, cov(url_reputation=1.0, social_engineering=1.0, financial=1.0), {"url_reputation", "social_engineering", "financial"}), "1.0", 0.5)
    assert r["rawScore"] == 80 and r["band"] == "CRITICAL"
    assert any(x["rule"] == "verified_malicious_floor" for x in r["rulesApplied"])
    assert enforcement("VERIFIED_MALICIOUS", None, r["band"])["action"] == "BLOCK"


def test_ai_suspicion_alone_never_blocks():
    assert enforcement("UNKNOWN", None, "CRITICAL")["action"] == "WARN"
    assert enforcement("NO_THREAT_DETECTED", None, "LOW")["action"] == "NONE"


def test_policy_version_and_contributions_recorded():
    r = calculate(RiskInput([f("financial", 0.8, "fin_fee", "f_x")], cov(financial=1.0), {"financial"}), "9.9", 0.5)
    assert r["policyVersion"] == "9.9" and r["contributions"][0]["countedFindingIds"] == ["f_x"]


def test_dedupe_keeps_strongest_instance():
    out = dedupe_findings([f("financial", 0.3, "a", "f_same"), f("financial", 0.9, "a", "f_same")])
    assert len(out) == 1 and out[0].severity == 0.9


def test_conflict_preserved():
    fs = [f("identity", 0.75, "id_domain_imitation", "f_l")]
    results = [AgentResult(agent="reputation", state="success", data={"verdict": "NO_THREAT_DETECTED"}, coverage={"url_reputation": 1}),
               AgentResult(agent="d", state="success", coverage={"identity": 1})]
    r = calculate(RiskInput(fs, results, {"url_reputation", "identity"}), "1.0", 0.5)
    assert r["conflicts"] and r["conflicts"][0]["type"] == "provider_clean_vs_structural_signals"
