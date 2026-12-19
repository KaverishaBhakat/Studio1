"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { useLiveScan } from "@/lib/live";
import { noxisApi } from "@/lib/api";
import SiteInspectionPanel, { SiteInspection } from "@/components/SiteInspectionPanel";

// Display names for the LangGraph nodes/agents the backend actually emits.
const AGENT_LABELS: Record<string, string> = {
  extraction: "Extraction Agent",
  social_engineering: "Social Engineering Agent",
  financial: "Financial Risk Agent",
  domain_identity: "Domain & Identity Agent",
  reputation: "Reputation Agent",
  site_inspection: "Site Inspection Agent",
  privacy_guardian: "Privacy Agent",
  retrieval: "Semantic Retrieval Agent",
  lexical: "Lexical Analysis",
};

const STAGES: Array<{ key: string; label: string; done: string }> = [
  { key: "validate", label: "Input Validation", done: "INPUT_VALIDATED" },
  { key: "privacy", label: "Privacy Gateway (NOXIS Veil)", done: "PRIVACY_REDACTION_COMPLETED" },
  { key: "extract", label: "Extraction", done: "EXTRACTION_COMPLETED" },
  { key: "risk", label: "Deterministic Risk Engine", done: "RISK_CALCULATED" },
  { key: "critic", label: "Synthesis + Critic Validation", done: "REPORT_VALIDATED" },
];

type AgentState = "WAITING" | "RUNNING" | "COMPLETED" | "UNAVAILABLE" | "NOT APPLICABLE";

// Agents that had nothing to evaluate are not failures; say what was missing in plain words.
const REASON_TEXT: Record<string, string> = {
  no_authoritative_reference: "no brand claim to verify",
  no_urls: "no link in the input",
  insufficient_evidence: "nothing to evaluate",
  no_text: "no text to analyse",
};

function fmt(ts?: number) {
  return ts ? new Date(ts).toLocaleTimeString() : "";
}

function describe(type: string, data?: Record<string, unknown>): string {
  const d = data ?? {};
  switch (type) {
    case "AGENT_STARTED":
      return `${AGENT_LABELS[String(d.agent)] ?? d.agent} started`;
    case "AGENT_COMPLETED":
      return `${AGENT_LABELS[String(d.agent)] ?? d.agent} completed · ${d.findings ?? 0} finding(s)${d.usedAi ? " · Gemini" : ""}`;
    case "AGENT_UNAVAILABLE":
      return `${AGENT_LABELS[String(d.agent)] ?? d.agent} unavailable (${d.reason ?? "no evidence"})`;
    case "PRIVACY_REDACTION_COMPLETED":
      return `Privacy gateway redacted ${d.redactedCount ?? 0} value(s)`;
    case "PATTERNS_RETRIEVED":
      return `Pattern retrieval: ${d.matches ?? 0} related pattern(s) · vector ${d.vector ?? "n/a"} · exact ${d.exact ?? "n/a"}`;
    case "REPUTATION_CHECK_COMPLETED":
      return `Reputation: ${d.verdict ?? "UNKNOWN"} · provider ${Array.isArray(d.providerStatus) ? d.providerStatus.join(",") : d.providerStatus ?? "n/a"}`;
    case "SITE_INSPECTED":
      return `Site inspected: ${d.domain ?? "?"} · ${String(d.verdict ?? "unknown").replace(/_/g, " ")}${d.safetyScore !== null && d.safetyScore !== undefined ? ` · safety ${d.safetyScore}/100` : ""}${d.fetched ? "" : " · page not loaded"}${d.aiUsed ? " · Gemini" : ""}`;
    case "DISPATCH_FAILED":
      return "Cloud dispatch could not reach this backend; NOXIS Core started the job directly";
    case "RISK_CALCULATED":
      return `Risk calculated: ${d.band ?? "?"}${d.score !== undefined && d.score !== null ? ` (${d.score}/100)` : ""}`;
    default:
      return type.replace(/_/g, " ").toLowerCase();
  }
}

export default function InvestigationRoomPage() {
  const params = useParams<{ id: string }>();
  const scanId = params?.id ?? "";
  const { scan, events, findings, mode, error } = useLiveScan(scanId);
  const status = scan?.status ?? "loading";
  const terminal = status === "completed" || status === "partial" || status === "failed";

  const agents = useMemo(() => {
    const m = new Map<string, { state: AgentState; detail?: string }>();
    for (const e of events) {
      const a = String(e.data?.agent ?? "");
      if (!a) continue;
      if (e.type === "AGENT_STARTED") m.set(a, { state: "RUNNING" });
      if (e.type === "AGENT_COMPLETED") m.set(a, { state: "COMPLETED", detail: `${e.data?.findings ?? 0} finding(s)` });
      if (e.type === "AGENT_UNAVAILABLE") {
        const reason = String(e.data?.reason ?? "");
        const na = REASON_TEXT[reason];
        m.set(a, na ? { state: "NOT APPLICABLE", detail: na } : { state: "UNAVAILABLE", detail: reason });
      }
    }
    return m;
  }, [events]);

  const seen = new Set(events.map((e) => e.type));

  // Once finished, load the report so the live-site inspection can be shown here too.
  const [site, setSite] = useState<SiteInspection | null>(null);
  useEffect(() => {
    if (!terminal || status === "failed" || !scanId) return;
    noxisApi.getScanReport(scanId).then((r) => setSite(r.report?.siteInspection ?? null)).catch(() => setSite(null));
  }, [terminal, status, scanId]);

  return (
    <AppShell title={`Investigation // ${scanId.slice(0, 12)}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <p className="nx-eyebrow">NOXIS CORE / LIVE INVESTIGATION</p>
            <h1 className="nx-h2" style={{ marginBottom: 0 }}>Intelligence in motion.</h1>
            <p className="nx-card-p" style={{ marginTop: 6 }}>
              Status: <strong data-testid="scan-status" style={{ color: terminal ? "#fff" : "var(--orange)" }}>{status.toUpperCase()}</strong> ·{" "}
              {mode === "reactive" ? "Live via Convex subscription" : mode === "polling" ? "Polling NOXIS Core" : mode === "connecting" ? "Connecting…" : "Disconnected"}
            </p>
          </div>
          <Link
            href={`/reports/${encodeURIComponent(scanId)}`}
            className="nx-btn-dark"
            aria-disabled={!terminal}
            style={{ opacity: terminal && status !== "failed" ? 1 : 0.5, pointerEvents: terminal && status !== "failed" ? "auto" : "none" }}
          >
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>{terminal ? "Open Trust Report" : "Report pending…"}</span>
          </Link>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <p style={{ fontSize: 12.5 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={() => window.location.reload()}>
              <span>Retry</span>
            </button>
          </div>
        )}
        {status === "failed" && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12.5 }}>The investigation failed ({String(scan?.error ?? "unknown error")}). No verdict was produced. Start a new scan to retry.</p>
          </div>
        )}
        {status === "partial" && (
          <div className="nx-bento nx-bento--charcoal">
            <p style={{ fontSize: 12.5 }}>Partial result: some agents or providers were unavailable. The report lists exactly what is missing.</p>
          </div>
        )}

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-3">
            <span className="nx-tag nx-tag--light">01 / INPUT (REDACTED)</span>
            <p style={{ fontSize: 11.5, color: "#555" }}>Type: {scan?.inputType ?? "—"}</p>
            <p style={{ fontSize: 11.5, color: "#333", wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
              {scan ? scan.redactedInput || "(image only)" : "Loading…"}
            </p>
          </div>

          <div className="nx-bento nx-bento--dark nx-col-5">
            <span className="nx-tag nx-tag--orange">02 / AGENT ORCHESTRATION</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {STAGES.slice(0, 3).map((s) => (
                <Row key={s.key} label={s.label} state={seen.has(s.done) ? "COMPLETED" : terminal ? "UNAVAILABLE" : "WAITING"} />
              ))}
              {agents.size === 0 && !terminal && <Row label="Specialist agents" state="WAITING" />}
              {[...agents.entries()].map(([a, v]) => (
                <Row key={a} label={AGENT_LABELS[a] ?? a} state={v.state} detail={v.detail} />
              ))}
              {STAGES.slice(3).map((s) => (
                <Row key={s.key} label={s.label} state={seen.has(s.done) ? "COMPLETED" : terminal ? "UNAVAILABLE" : "WAITING"} />
              ))}
            </div>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">03 / EVENT STREAM ({events.length})</span>
            {!events.length ? (
              <p className="nx-card-p">{terminal ? "No events were recorded." : "Waiting for the first backend event…"}</p>
            ) : (
              <div style={{ maxHeight: 360, overflowY: "auto" }}>
                {events.map((ev) => (
                  <div key={ev.seq} style={{ padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.1)", fontSize: 11.5 }}>
                    <span style={{ color: "#777" }}>#{ev.seq} {fmt(ev.createdAt)}</span>
                    <div>{describe(ev.type, ev.data)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {site && <SiteInspectionPanel data={site} title="LIVE SITE INSPECTION · PAGE FETCHED ON NOXIS CORE" />}

        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">04 / FINDINGS ({findings.length})</span>
          {!findings.length ? (
            <p className="nx-card-p">{terminal ? "No findings were recorded for this input." : "No findings recorded yet."}</p>
          ) : (
            findings.map((f) => (
              <div key={f.findingId} style={{ padding: "10px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, gap: 8 }}>
                  <strong>
                    {AGENT_LABELS[f.agent] ?? f.agent} · {f.indicatorType?.replace(/_/g, " ")}
                  </strong>
                  <span className="nx-tag nx-tag--orange">
                    {typeof f.severity === "number" ? `severity ${f.severity.toFixed(2)}` : f.severity} · {f.verification}
                  </span>
                </div>
                {f.excerpt && <p style={{ fontSize: 12.5, marginTop: 4, fontWeight: 600 }}>&ldquo;{f.excerpt}&rdquo;</p>}
                {f.explanation && <p className="nx-card-p">{f.explanation}</p>}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}

function Row({ label, state, detail }: { label: string; state: AgentState; detail?: string }) {
  const color = state === "COMPLETED" ? "#ffffff" : state === "RUNNING" ? "var(--orange)" : state === "UNAVAILABLE" ? "#a09fa3" : "#666";
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", borderRadius: 6, background: "#141414", border: "1px solid #262626", fontSize: 11.5, gap: 8 }}>
      <span>{label}</span>
      <span style={{ fontSize: 10, color, textAlign: "right" }}>
        {state}
        {detail ? ` · ${detail}` : ""}
      </span>
    </div>
  );
}
