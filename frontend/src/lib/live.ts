"use client";

/**
 * Live investigation state via Convex reactive subscriptions (WebSocket).
 * Subscribes to the owner-scoped public queries scans:get / scans:events / scans:findings
 * with the user's Convex Auth token, so the UI updates the moment the backend persists
 * an event. No artificial timers: if Convex is unreachable we fall back to polling the
 * real FastAPI events endpoint and say so in the UI.
 */
import { useEffect, useRef, useState } from "react";
import { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { CONVEX_URL, getAccessToken } from "./auth";
import { noxisApi, ScanEvent, ScanFinding, ScanSummary } from "./api";

let shared: ConvexClient | null = null;

function client(): ConvexClient | null {
  if (!CONVEX_URL) return null;
  if (!shared) {
    shared = new ConvexClient(CONVEX_URL);
    shared.setAuth(async ({ forceRefreshToken }) => getAccessToken(forceRefreshToken));
  }
  return shared;
}

const qGet = makeFunctionReference<"query">("scans:get");
const qEvents = makeFunctionReference<"query">("scans:events");
const qFindings = makeFunctionReference<"query">("scans:findings");

export type LiveMode = "connecting" | "reactive" | "polling" | "error";

export interface LiveScan {
  scan: ScanSummary | null;
  events: ScanEvent[];
  findings: ScanFinding[];
  mode: LiveMode;
  error: string | null;
}

const TERMINAL = new Set(["completed", "partial", "failed"]);

function mergeEvents(prev: ScanEvent[], next: ScanEvent[]): ScanEvent[] {
  // Dedupe by seq and keep order even if events arrive out of order.
  const bySeq = new Map<number, ScanEvent>();
  for (const e of prev) bySeq.set(e.seq, e);
  for (const e of next) bySeq.set(e.seq, e);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

export function useLiveScan(scanId: string): LiveScan {
  const [state, setState] = useState<LiveScan>({ scan: null, events: [], findings: [], mode: "connecting", error: null });
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!scanId) return;
    let cancelled = false;
    const c = client();
    const unsubs: Array<() => void> = [];

    const startPolling = (reason: string) => {
      if (cancelled || pollRef.current) return;
      setState((s) => ({ ...s, mode: "polling", error: s.scan ? null : reason }));
      let after = -1;
      const tick = async () => {
        try {
          const [scan, evs, findings] = await Promise.all([
            noxisApi.getScan(scanId),
            noxisApi.getScanEvents(scanId, after),
            noxisApi.getScanFindings(scanId),
          ]);
          if (cancelled) return;
          if (evs.length) after = Math.max(after, ...evs.map((e) => e.seq));
          setState((s) => ({ ...s, scan, findings, events: mergeEvents(s.events, evs), error: null }));
          if (TERMINAL.has(scan.status)) return;
        } catch (err) {
          if (cancelled) return;
          setState((s) => ({ ...s, mode: "error", error: err instanceof Error ? err.message : "Investigation unavailable." }));
          return;
        }
        pollRef.current = setTimeout(tick, 1500);
      };
      void tick();
    };

    if (!c) {
      startPolling("Convex URL not configured");
    } else {
      const onErr = (e: Error) => {
        if (cancelled) return;
        const msg = /not found|NOT_FOUND|ArgumentValidationError|Invalid argument/i.test(e.message)
          ? "Investigation not found, or you do not have access to it."
          : /unauth/i.test(e.message)
            ? "Your session has ended. Sign in again."
            : null;
        if (msg) setState((s) => ({ ...s, mode: "error", error: msg }));
        else startPolling("Live connection failed; polling NOXIS Core.");
      };
      unsubs.push(
        c.onUpdate(qGet, { scanId }, (scan) => !cancelled && setState((s) => ({ ...s, scan: scan as ScanSummary, mode: "reactive" })), onErr),
        c.onUpdate(qEvents, { scanId }, (evs) => !cancelled && setState((s) => ({ ...s, events: mergeEvents(s.events, (evs as ScanEvent[]) ?? []) })), onErr),
        c.onUpdate(qFindings, { scanId }, (f) => !cancelled && setState((s) => ({ ...s, findings: (f as ScanFinding[]) ?? [] })), onErr)
      );
      // If the socket never delivers, fall back to the REST endpoints.
      const guard = setTimeout(() => {
        setState((s) => {
          if (!s.scan && s.mode === "connecting") startPolling("Live connection slow; polling NOXIS Core.");
          return s;
        });
      }, 6000);
      unsubs.push(() => clearTimeout(guard));
    }

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
      if (pollRef.current) clearTimeout(pollRef.current);
      pollRef.current = null;
    };
  }, [scanId]);

  return state;
}
