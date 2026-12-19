"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi, ScanEvent, ScanFinding, ScanSummary } from "@/lib/api";
import { getSession } from "@/lib/session";

const PIPELINE_AGENTS = [
  "Extraction Agent",
  "Social Engineering Agent",
  "Financial Risk Agent",
  "Domain & Identity Agent",
  "Privacy Agent",
  "Retrieval Agent",
  "Deterministic Risk Engine",
  "Synthesis Agent",
  "Critic Agent",
];

export default function InvestigationRoomPage() {
  const params = useParams<{ id: string }>();
  const scanId = params?.id ?? "";
  const [scan, setScan] = useState<ScanSummary | null>(null);
  const [events, setEvents] = useState<ScanEvent[]>([]);
  const [findings, setFindings] = useState<ScanFinding[]>([]);
  const [error, setError] = useState("");

  const fetchAll = useCallback(async () => {
    if (!scanId) return;
    setError("");
    const token = getSession()?.token;
    try {
      const [s, ev, fn] = await Promise.all([
        noxisApi.getScan(scanId, token),
        noxisApi.getScanEvents(scanId, 0, token),
        noxisApi.getScanFindings(scanId, token),
      ]);
      setScan(s);
      setEvents(ev.events ?? []);
      setFindings(fn.findings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load investigation.");
    }
  }, [scanId]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const isDone = scan?.status === "completed" || scan?.status === "partial";

  return (
    <AppShell title={`Investigation // ${scanId}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark" style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <p className="nx-eyebrow">NOXIS CORE / LIVE INVESTIGATION</p>
            <h1 className="nx-h2" style={{ marginBottom: 0 }}>Intelligence in motion.</h1>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="nx-btn-light" onClick={() => void fetchAll()}>
              <span>Refresh</span>
            </button>
            <Link href={`/reports/${encodeURIComponent(scanId)}`} className="nx-btn-dark">
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>Open Trust Report</span>
            </Link>
          </div>
        </div>

        {error && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12.5 }}>{error}</p>
          </div>
        )}

        <div className="nx-grid-12">
          {/* Left Panel: Input & Context */}
          <div className="nx-bento nx-bento--white nx-col-3">
            <span className="nx-tag nx-tag--light">01 / INPUT CONTEXT</span>
            <p style={{ fontSize: 12, fontWeight: 600 }}>Status: {scan?.status ?? "loading"}</p>
            <p style={{ fontSize: 11.5, color: "#555" }}>Type: {scan?.inputType ?? "—"}</p>
            <p style={{ fontSize: 11.5, color: "#333", wordBreak: "break-word" }}>
              {scan?.redactedInput ?? "Awaiting redacted input..."}
            </p>
          </div>

          {/* Center Panel: Agent Orchestration */}
          <div className="nx-bento nx-bento--dark nx-col-5">
            <span className="nx-tag nx-tag--orange">02 / AGENT ORCHESTRATION</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {PIPELINE_AGENTS.map((agent) => (
                <div
                  key={agent}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "8px 10px",
                    borderRadius: 6,
                    background: "#141414",
                    border: "1px solid #262626",
                    fontSize: 11.5,
                  }}
                >
                  <span>{agent}</span>
                  <span style={{ fontSize: 10, color: isDone ? "#ffffff" : "var(--orange)" }}>
                    {isDone ? "COMPLETED" : scan ? "RUNNING" : "WAITING"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Panel: Evidence Stream */}
          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">03 / EVIDENCE STREAM</span>
            {!events.length ? (
              <p className="nx-card-p">No backend events received yet.</p>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.seq}
                  style={{
                    padding: "7px 0",
                    borderBottom: "1px solid rgba(17,17,17,0.1)",
                    fontSize: 11.5,
                  }}
                >
                  <strong>#{ev.seq}</strong> {ev.type}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Bottom Panel: Findings */}
        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">04 / FINDINGS ({findings.length})</span>
          {!findings.length ? (
            <p className="nx-card-p">No findings recorded yet for this investigation.</p>
          ) : (
            findings.map((f) => (
              <div key={f.findingId} style={{ padding: "10px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                  <strong>{f.agent}</strong>
                  <span className="nx-tag nx-tag--orange">{f.severity}</span>
                </div>
                <p style={{ fontSize: 12.5, marginTop: 4 }}>{f.excerpt}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
