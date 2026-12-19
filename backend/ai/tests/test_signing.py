import time

import pytest

from app.security.signing import NonceCache, SignatureError, sign, signed_headers, verify_request

SECRET = "x" * 48


def test_round_trip_and_replay_rejected():
    body = '{"op":"x"}'
    h = signed_headers(SECRET, body)
    cache = NonceCache(600)
    verify_request(SECRET, 300, cache, h["x-fraudx-timestamp"], h["x-fraudx-nonce"], h["x-fraudx-signature"], body)
    with pytest.raises(SignatureError) as e:
        verify_request(SECRET, 300, cache, h["x-fraudx-timestamp"], h["x-fraudx-nonce"], h["x-fraudx-signature"], body)
    assert e.value.code == "REPLAYED_REQUEST"


@pytest.mark.parametrize("mutate,code", [
    (lambda ts, n, s, b: (ts, n, s, b + " "), "BAD_SIGNATURE"),
    (lambda ts, n, s, b: (str(int(ts) - 1000), n, sign(SECRET, str(int(ts) - 1000), n, b), b), "EXPIRED_REQUEST"),
    (lambda ts, n, s, b: (ts, "nothex", s, b), "BAD_SIGNATURE_HEADERS"),
    (lambda ts, n, s, b: (ts, n, sign("y" * 48, ts, n, b), b), "BAD_SIGNATURE"),
])
def test_rejections(mutate, code):
    body = '{"op":"x"}'
    ts, n = str(int(time.time())), "ab" * 16
    args = mutate(ts, n, sign(SECRET, ts, n, body), body)
    with pytest.raises(SignatureError) as e:
        verify_request(SECRET, 300, NonceCache(600), *args[:3], args[3])
    assert e.value.code == code


def test_matches_convex_canonical_form():
    # Same canonical string as convex/lib/hmac.ts: `${ts}.${nonce}.${body}` -> hex HMAC-SHA256
    import hashlib, hmac
    assert sign("k", "1", "n", "b") == hmac.new(b"k", b"1.n.b", hashlib.sha256).hexdigest()



def test_rate_limiter_window(monkeypatch):
    import pytest as _p
    from app.security import rate_limit
    from app.utils.errors import AppError
    t = [1000.0]
    monkeypatch.setattr(rate_limit.time, "monotonic", lambda: t[0])
    rl = rate_limit.RateLimiter()
    for _ in range(3):
        rl.check("k", 3, 60)
    with _p.raises(AppError) as e:
        rl.check("k", 3, 60)
    assert e.value.status == 429
    rl.check("other", 3, 60)  # keys are independent
    t[0] += 60.1
    rl.check("k", 3, 60)  # window slid
