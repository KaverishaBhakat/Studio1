import pytest

from app.services.url_analysis import UrlRejected, analyze_url, extract_urls, lookup_targets, redact_query


def types(url):
    return [i["type"] for i in analyze_url(url).indicators]


@pytest.mark.parametrize("url,code", [("javascript:alert(1)", "UNSUPPORTED_SCHEME"), ("data:text/html,x", "UNSUPPORTED_SCHEME"),
                                      ("ftp://x.com", "UNSUPPORTED_SCHEME"), ("http://x.com:abc/", "INVALID_PORT")])
def test_rejects_unsafe_schemes(url, code):
    with pytest.raises(UrlRejected) as e:
        analyze_url(url)
    assert e.value.code == code


@pytest.mark.parametrize("url,reason", [
    ("http://127.0.0.1/admin", "PRIVATE_NETWORK_TARGET"), ("http://10.0.0.5/", "PRIVATE_NETWORK_TARGET"),
    ("http://169.254.169.254/latest/meta-data", "PRIVATE_NETWORK_TARGET"), ("http://[::1]/", "PRIVATE_NETWORK_TARGET"),
    ("http://localhost:8000/", "PRIVATE_NETWORK_TARGET"), ("http://printer.local/", "PRIVATE_NETWORK_TARGET"),
    ("https://user:pass@paytm.com.evil.test/", "CREDENTIALS_IN_URL"),
])
def test_ssrf_targets_not_eligible_for_lookup(url, reason):
    f = analyze_url(url)
    assert not f.eligible_for_lookup and f.ineligible_reason == reason


def test_homoglyph_and_punycode():
    t = types("https://аmazon.in/")  # Cyrillic а
    assert "punycode_domain" in t and "homoglyph_brand_imitation" in t
    assert analyze_url("https://аmazon.in/").host.startswith("xn--")


def test_lookalike_and_brand_abuse():
    assert "lookalike_domain" in types("https://hdfcbnak.com/verify")
    assert "brand_in_unofficial_domain" in types("https://sbi-kyc-update.test/login")
    assert types("https://www.hdfcbank.com/") == ["official_domain"]


def test_ip_shortener_and_query_redaction():
    assert "ip_address_host" in types("http://45.33.32.156/login")
    assert "url_shortener" in types("https://bit.ly/abc")
    assert redact_query("https://x.test/a?otp=1234&page=2") == "https://x.test/a?otp=[REDACTED]&page=2"


def test_extract_urls_skips_email_domains_and_files():
    urls = extract_urls("Apply at careers.test/apply. Mail [EMAIL_REDACTED]@corp.test. See offer.pdf")
    assert urls == ["careers.test/apply"]


def test_lookup_targets_include_parent_domains():
    t = lookup_targets(analyze_url("https://a.login.bad.test/x"))
    assert "bad.test" in t and "login.bad.test" in t and "a.login.bad.test" in t and "test" not in t
    t = lookup_targets(analyze_url("https://secure.hdfcbank.com.evil.co.in/"))
    assert "evil.co.in" in t and "co.in" not in t
