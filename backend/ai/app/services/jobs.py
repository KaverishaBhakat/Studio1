"""Executes investigation jobs dispatched by Convex.

Durability lives in Convex (scan status, attempt numbers, stale-job cron).
This runner only keeps a short in-memory view to bound concurrency and drop
duplicate deliveries of the same (scanId, attempt).
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from app.config import Settings
from app.graph.state import Deps
from app.graph.workflow import GRAPH, InvalidInput
from app.services.redaction import PrivacyGateway
from app.utils.errors import AppError

logger = logging.getLogger("fraudx.jobs")

HEARTBEAT_SECONDS = 20


class JobRunner:
    def __init__(self, settings: Settings, convex, gemini, reputation, gateway: PrivacyGateway, geniffy=None) -> None:
        self._s = settings
        self._convex = convex
        self._gemini = gemini
        self._reputation = reputation
        self._gateway = gateway
        self._geniffy = geniffy
        self._sem = asyncio.Semaphore(settings.max_concurrent_jobs)
        self._seen: dict[str, float] = {}
        self._tasks: set[asyncio.Task] = set()
        self.max_backlog = settings.max_concurrent_jobs * 4

    @property
    def active(self) -> int:
        return len(self._tasks)

    def accept(self, job: dict[str, Any]) -> str:
        key = f"{job['scanId']}:{job['attempt']}"
        now = time.time()
        for k in [k for k, t in self._seen.items() if t < now - 3600]:
            del self._seen[k]
        if key in self._seen:
            return "duplicate"
        if len(self._tasks) >= self.max_backlog:
            raise AppError(503, "BACKLOG_FULL", "Investigation capacity reached; Convex will retry")
        self._seen[key] = now
        task = asyncio.create_task(self._run(job))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return "accepted"

    async def drain(self, timeout: float = 20) -> None:
        if self._tasks:
            await asyncio.wait(self._tasks, timeout=timeout)

    async def _run(self, job: dict[str, Any]) -> None:
        scan_id, attempt = job["scanId"], job["attempt"]
        seq = 0
        stale = False

        async def emit(event_type: str, data: dict | None = None) -> None:
            nonlocal seq, stale
            if stale:
                return
            try:
                if event_type == "_STATUS":
                    res = await self._convex.event("scans.heartbeat", {"scanId": scan_id, "attempt": attempt, "status": data["status"]})
                else:
                    seq += 1
                    res = await self._convex.event("scans.recordEvent", {"scanId": scan_id, "attempt": attempt, "eventKey": f"{seq}:{event_type}",
                                                                          "type": event_type, **({"data": data} if data else {})})
                if res and not res.get("accepted", True):
                    # Late write from a superseded attempt: stop talking to Convex.
                    stale = True
            except Exception:
                logger.info("event delivery failed for %s", event_type)

        async def heartbeat() -> None:
            while True:
                await asyncio.sleep(HEARTBEAT_SECONDS)
                if stale:
                    return
                try:
                    await self._convex.event("scans.heartbeat", {"scanId": scan_id, "attempt": attempt}, retries=1)
                except Exception:
                    pass

        async with self._sem:
            hb = asyncio.create_task(heartbeat())
            started = time.perf_counter()
            try:
                image = None
                if job.get("imageUrl"):
                    image = await self._convex.download_storage(job["imageUrl"], self._s.max_upload_bytes)
                deps = Deps(self._s, self._gemini, self._reputation, self._convex, self._gateway, emit, geniffy=self._geniffy)
                state = {
                    "scan_id": scan_id, "owner_id": job.get("ownerId", ""), "attempt": attempt,
                    "input_type": job["inputType"], "text": job["redactedInput"],
                    "consent": job["consent"], "privacy": job["privacy"], "qr": job.get("qr"), "image_png": image,
                    "language": {"preferred": job.get("language")},
                }
                await GRAPH.ainvoke(state, config={"configurable": {"deps": deps}, "max_concurrency": 6, "recursion_limit": 40})
                logger.info("scan finished", extra={"fields": {"scanId": scan_id, "attempt": attempt, "ms": int((time.perf_counter() - started) * 1000)}})
            except InvalidInput as e:
                await self._fail(scan_id, attempt, f"invalid_input:{e}")
            except Exception as e:
                logger.exception("scan failed: %s", type(e).__name__)
                # Leave Convex-unavailable failures to the stale-job cron (retryable); report others.
                await self._fail(scan_id, attempt, f"investigation_error:{type(e).__name__}")
            finally:
                hb.cancel()

    async def _fail(self, scan_id: str, attempt: int, reason: str) -> None:
        try:
            await self._convex.event("scans.fail", {"scanId": scan_id, "attempt": attempt, "error": reason})
        except Exception:
            logger.warning("could not report failure; stale-job recovery will handle it")
