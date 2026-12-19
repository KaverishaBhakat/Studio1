"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { errorMessage, noxisApi, ScanSummary } from "@/lib/api";
import { convexQuery } from "@/lib/auth";

const INPUT = ["all", "text", "url", "screenshot", "qr", "email", "recruitment", "financial_request", "sms", "whatsapp", "job_offer", "phishing"];
const BANDS = ["all", "LOW", "MODERATE", "HIGH", "CRITICAL", "INCONCLUSIVE"];
const RANGES: Array<{ id: string; label: string; ms: number }> = [
  { id: "all", label: "Any time", ms: 0 },
  { id: "1d", label: "24 hours", ms: 864e5 },
  { id: "7d", label: "7 days", ms: 7 * 864e5 },
  { id: "30d", label: "30 days", ms: 30 * 864e5 },
];

const selectStyle: React.CSSProperties = { height: 36, padding: "0 10px", borderRadius: 6, border: "1px solid #303030", background: "#000", color: "#fff", fontFamily: "var(--mono)", fontSize: 12 };

interface IncidentRow {
  _id: string;
  scenarios: string[];
  status: string;
  createdAt: number;
}

export default function HistoryPage() {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("all");
  const [band, setBand] = useState("all");
  const [range, setRange] = useState("all");
  const [error, setError] = useState("");
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);

  const loadPage = useCallback(async (from: string | null) => {
    setLoading(true);
    setError("");
    try {
      const res = await noxisApi.listScans(from, 25);
      setScans((prev) => (from ? [...prev, ...res.page] : res.page));
      setCursor(res.continueCursor);
      setDone(res.isDone);
    } catch (err) {
      setError(errorMessage(err, "History unavailable."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPage(null);
    void convexQuery<IncidentRow[]>("incidents:mine").then(setIncidents).catch(() => setIncidents([]));
  }, [loadPage]);

  const since = RANGES.find((r) => r.id === range)?.ms ?? 0;
  const q = search.trim().toLowerCase();
  const filtered = scans.filter(
    (s) =>
      (!q || (s.redactedInput ?? "").toLowerCase().includes(q) || s.scanId.toLowerCase().includes(q)) &&
      (input === "all" || s.inputType === input) &&
      (band === "all" || String(s.riskBand ?? "").toUpperCase() === band) &&
      (!since || (s.createdAt ?? 0) >= Date.now() - since)
  );

  return (
    <AppShell title="Investigation Archive">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">09 / ARCHIVE</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Your intelligence archive.</h1>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              type="search"
              aria-label="Search investigations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search redacted text or ID…"
              style={{ ...selectStyle, flex: 1, minWidth: 200 }}
            />
            <select aria-label="Input type" value={input} onChange={(e) => setInput(e.target.value)} style={selectStyle}>
              {INPUT.map((i) => <option key={i} value={i}>{i === "all" ? "All inputs" : i.replace(/_/g, " ")}</option>)}
            </select>
            <select aria-label="Risk band" value={band} onChange={(e) => setBand(e.target.value)} style={selectStyle}>
              {BANDS.map((b) => <option key={b} value={b}>{b === "all" ? "All risk bands" : b}</option>)}
            </select>
            <select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)} style={selectStyle}>
              {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </div>
          <p className="nx-card-p" style={{ fontSize: 10.5 }}>Filters apply to the {scans.length} investigation(s) loaded{done ? "" : "; load more to search older records"}.</p>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={() => void loadPage(null)}><span>Retry</span></button>
          </div>
        )}

        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">INVESTIGATIONS ({filtered.length})</span>
          {loading && !scans.length ? (
            <p className="nx-card-p">Loading…</p>
          ) : !filtered.length ? (
            <p className="nx-card-p">{scans.length ? "No investigation matches these filters." : "No investigations yet. Start with something suspicious."}</p>
          ) : (
            filtered.map((s) => (
              <div key={s.scanId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid rgba(17,17,17,0.08)", gap: 12, flexWrap: "wrap" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.redactedInput?.slice(0, 90) || "(image)"}
                  </div>
                  <div style={{ fontSize: 10.5, color: "#666" }}>
                    {s.inputType.replace(/_/g, " ").toUpperCase()} · {s.status}
                    {s.riskBand ? ` · ${s.riskBand}` : ""}
                    {typeof s.riskScore === "number" ? ` (${s.riskScore})` : ""}
                    {s.source === "extension" ? " · from NOXIS Shield" : ""}
                    {s.createdAt ? ` · ${new Date(s.createdAt).toLocaleString()}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12 }}>
                  <Link href={`/investigation/${encodeURIComponent(s.scanId)}`} style={{ fontSize: 11.5 }}>Timeline</Link>
                  <Link href={`/reports/${encodeURIComponent(s.scanId)}`} style={{ fontSize: 11.5, fontWeight: 600 }}>Report →</Link>
                </div>
              </div>
            ))
          )}
          {!done && (
            <button type="button" className="nx-btn-light" disabled={loading} onClick={() => void loadPage(cursor)} style={{ width: "fit-content" }}>
              <span>{loading ? "Loading…" : "Load more"}</span>
            </button>
          )}
        </div>

        <div className="nx-bento nx-bento--soft">
          <span className="nx-tag nx-tag--light">INCIDENTS ({incidents.length})</span>
          {!incidents.length ? (
            <p className="nx-card-p">No incident response cases.</p>
          ) : (
            incidents.map((i) => (
              <div key={i._id} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                <span>{i.scenarios.map((x) => x.replace(/_/g, " ")).join(", ")} · {i.status} · {new Date(i.createdAt).toLocaleString()}</span>
                <Link href={`/incidents/${encodeURIComponent(i._id)}`} style={{ fontWeight: 600 }}>Open →</Link>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
