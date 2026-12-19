"""SSRF-safe page fetcher for the site inspector.

The page is fetched by the server, never in the user's browser, and nothing on it is executed.
Protections:
- Every TCP connection (including each redirect hop) is resolved and checked here, and the
  socket connects to the checked IP itself, so DNS rebinding cannot reach internal addresses.
- Only public (globally routable) IPv4/IPv6 addresses, only ports 80 and 443, only http(s).
- GET only, no cookies, no proxies from the environment, bounded redirects, body and time limits.
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
import ssl
import time
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit

import certifi
import httpcore

MAX_BYTES = 1_500_000
MAX_REDIRECTS = 6
ALLOWED_PORTS = {80, 443}
TOTAL_TIMEOUT = 14.0
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0 Safari/537.36 NOXIS-SiteInspector/1.0"
)


class BlockedDestination(Exception):
    """The destination resolves to a non-public address or uses a disallowed port/scheme."""


def _is_public(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip.split("%")[0])
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_global and not addr.is_multicast


async def resolve_public(host: str, port: int) -> list[str]:
    """Resolve host; raise BlockedDestination unless EVERY address is public."""
    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise ConnectionError(f"dns_failed:{e.strerror or e}") from e
    ips = list(dict.fromkeys(i[4][0] for i in infos))
    if not ips:
        raise ConnectionError("dns_no_addresses")
    bad = [ip for ip in ips if not _is_public(ip)]
    if bad:
        raise BlockedDestination("resolves_to_non_public_address")
    return ips


class _SafeBackend(httpcore.AsyncNetworkBackend):
    def __init__(self) -> None:
        self._inner = httpcore.AnyIOBackend()
        self.peer_ips: list[str] = []

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if port not in ALLOWED_PORTS:
            raise BlockedDestination(f"port_{port}_not_allowed")
        ips = await resolve_public(host, port)
        self.peer_ips.append(ips[0])
        # Connect to the vetted IP. TLS still verifies the certificate against the hostname.
        return await self._inner.connect_tcp(ips[0], port, timeout=timeout, local_address=local_address, socket_options=socket_options)

    async def connect_unix_socket(self, *a, **k):  # pragma: no cover - never allowed
        raise BlockedDestination("unix_sockets_not_allowed")

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


@dataclass
class Hop:
    url: str
    status: int
    location: str | None = None


@dataclass
class FetchResult:
    requested_url: str
    final_url: str | None = None
    status: int | None = None
    headers: dict[str, str] = field(default_factory=dict)
    body: bytes = b""
    truncated: bool = False
    content_type: str = ""
    hops: list[Hop] = field(default_factory=list)
    tls: dict | None = None
    peer_ip: str | None = None
    elapsed_ms: int = 0
    error: str | None = None
    blocked: bool = False


def _cert_info(stream) -> dict | None:
    try:
        sslobj = stream.get_extra_info("ssl_object")
    except Exception:
        return None
    if sslobj is None:
        return None
    info: dict = {"protocol": sslobj.version()}
    cert = sslobj.getpeercert() or {}
    if cert:
        def _name(seq):
            vals = {k: v for rdn in seq for k, v in rdn}
            return " · ".join(v for v in (vals.get("organizationName"), vals.get("commonName")) if v)
        info["subject"] = _name(cert.get("subject", ()))
        info["issuer"] = _name(cert.get("issuer", ()))
        try:
            not_after = ssl.cert_time_to_seconds(cert["notAfter"])
            not_before = ssl.cert_time_to_seconds(cert["notBefore"])
            info["notAfter"] = int(not_after * 1000)
            info["validDays"] = int((not_after - not_before) / 86400)
            info["expiresInDays"] = int((not_after - time.time()) / 86400)
        except (KeyError, ValueError):
            pass
        info["altNames"] = [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"][:10]
    return info


async def _fetch_once(url: str, verify: bool) -> FetchResult:
    ctx = ssl.create_default_context(cafile=certifi.where())
    if not verify:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    backend = _SafeBackend()
    res = FetchResult(requested_url=url)
    t0 = time.perf_counter()
    async with httpcore.AsyncConnectionPool(ssl_context=ctx, network_backend=backend, max_connections=4, retries=0) as pool:
        current = url
        for _ in range(MAX_REDIRECTS + 1):
            parts = urlsplit(current)
            if parts.scheme not in ("http", "https"):
                raise BlockedDestination(f"scheme_{parts.scheme}_not_allowed")
            headers = [(b"User-Agent", USER_AGENT.encode()), (b"Accept", b"text/html,application/xhtml+xml;q=0.9,*/*;q=0.5"),
                       (b"Accept-Language", b"en-IN,en;q=0.8,hi;q=0.5"), (b"Accept-Encoding", b"identity")]
            timeouts = {"connect": 6.0, "read": 8.0, "write": 5.0, "pool": 5.0}
            async with pool.stream("GET", current, headers=headers, extensions={"timeout": timeouts}) as resp:
                hdrs = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in resp.headers}
                stream = resp.extensions.get("network_stream")
                if parts.scheme == "https" and stream is not None and res.tls is None:
                    res.tls = _cert_info(stream)
                location = hdrs.get("location")
                res.hops.append(Hop(current, resp.status, location))
                if resp.status in (301, 302, 303, 307, 308) and location:
                    current = urljoin(current, location)
                    continue
                res.final_url, res.status, res.headers = current, resp.status, hdrs
                res.content_type = hdrs.get("content-type", "")
                body = bytearray()
                async for chunk in resp.aiter_stream():
                    body.extend(chunk)
                    if len(body) > MAX_BYTES:
                        res.truncated = True
                        break
                res.body = bytes(body[:MAX_BYTES])
                break
        else:
            res.error = "too_many_redirects"
    res.peer_ip = backend.peer_ips[-1] if backend.peer_ips else None
    res.elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return res


async def fetch_page(url: str) -> FetchResult:
    """Fetch url safely. Never raises: problems are reported in .error / .blocked / .tls."""
    try:
        try:
            res = await asyncio.wait_for(_fetch_once(url, verify=True), timeout=TOTAL_TIMEOUT)
            if res.tls is not None:
                res.tls["valid"] = True
            return res
        except (httpcore.ConnectError, ssl.SSLError) as e:
            msg = str(e)
            if "CERTIFICATE_VERIFY_FAILED" not in msg and "certificate" not in msg.lower() and "SSL" not in msg:
                raise
            # Certificate problem: record it, then fetch again without verification to analyse the content.
            reason = msg.split("certificate verify failed:")[-1].strip(" )'\"")[:160] if "verify failed" in msg else msg[:160]
            res = await asyncio.wait_for(_fetch_once(url, verify=False), timeout=TOTAL_TIMEOUT)
            res.tls = {**(res.tls or {}), "valid": False, "error": reason}
            return res
    except BlockedDestination as e:
        return FetchResult(requested_url=url, error=f"blocked:{e}", blocked=True)
    except asyncio.TimeoutError:
        return FetchResult(requested_url=url, error="timeout")
    except (httpcore.ConnectError, httpcore.ConnectTimeout, ConnectionError, OSError) as e:
        return FetchResult(requested_url=url, error=f"connect_failed:{str(e)[:120]}")
    except (httpcore.ReadTimeout, httpcore.ReadError, httpcore.RemoteProtocolError, httpcore.UnsupportedProtocol) as e:
        return FetchResult(requested_url=url, error=f"read_failed:{type(e).__name__}")
