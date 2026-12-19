"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi, TrustReport } from "@/lib/api";
import SiteInspectionPanel from "@/components/SiteInspectionPanel";

function actionText(a: TrustReport["recommendedActions"] extends (infer T)[] | undefined ? T : never): string {
  if (typeof a === "string") return a;
  return a?.text ?? a?.action ?? a?.title ?? JSON.stringify(a);
}

export default function TrustReportPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const scanId = params?.id ?? "";
  const [report, setReport] = useState<TrustReport | null>(null);
  const [status, setStatus] = useState<string>("loading");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = () => {
    setError("");
    noxisApi
      .getScanReport(scanId)
      .then((r) => {
        setStatus(r.status);
        setReport(r.report);
      })
      .catch((err) => setError(errorMessage(err, "Report unavailable.")));
  };

  useEffect(() => {
    if (scanId) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  // While the investigation is still running, refresh until it reaches a terminal state.
  const running = !!scanId && !report && !error && !["completed", "partial", "failed", "loading"].includes(status);
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(load, 2000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await noxisApi.deleteScan(scanId);
      router.push("/history");
    } catch (err) {
      setError(errorMessage(err, "Delete failed."));
      setDeleting(false);
    }
  };

  const risk = report?.risk;
  const pending = !report && !error && status !== "loading";

  return (
    <AppShell title={`Trust Report // ${scanId.slice(0, 12)}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark" style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ maxWidth: 640 }}>
            <p className="nx-eyebrow">TRUST REPORT / {report?.classification?.category?.replace(/_/g, " ").toUpperCase() ?? "—"}</p>
            <h1 className="nx-h2" style={{ marginBottom: 4 }}>Risk, explained.</h1>
            {report?.classification?.summary && <p style={{ fontSize: 13.5, marginTop: 6 }}>{report.classification.summary}</p>}
            {report?.classification?.explanation && <p className="nx-card-p">{report.classification.explanation}</p>}
            <p className="nx-card-p" style={{ fontSize: 10.5, marginTop: 6 }}>
              Summary source: {report?.classification?.summarySource === "ai_validated" ? "Gemini (validated against findings)" : "template from verified findings"}
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div data-testid="risk-score" style={{ fontSize: 38, fontWeight: 700, color: "var(--orange)" }}>
              {risk?.score !== undefined && risk?.score !== null ? `${risk.score}/100` : "—"}
            </div>
            <span className="nx-tag" data-testid="risk-band">{risk?.band ?? "UNKNOWN"}</span>
            {risk?.coverage !== undefined && <p className="nx-card-p">Evidence coverage {Math.round(risk.coverage * 100)}%</p>}
            {report?.enforcement && <p className="nx-card-p">Browser action: {report.enforcement.action}</p>}
          </div>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12.5 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={load}><span>Retry</span></button>
          </div>
        )}
        {pending && (
          <div className="nx-bento nx-bento--charcoal" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12.5 }}>The investigation is still running (status: {status}). This page refreshes automatically.</p>
            <Link href={`/investigation/${encodeURIComponent(scanId)}`} className="nx-btn-light"><span>Watch investigation</span></Link>
          </div>
        )}

        {report && (
          <>
            {report.siteInspection && <SiteInspectionPanel data={report.siteInspection} />}

            <div className="nx-grid-12">
              <div className="nx-bento nx-bento--white nx-col-6">
                <span className="nx-tag nx-tag--light">SCORE CONTRIBUTIONS · POLICY {risk?.policyVersion}</span>
                {!risk?.contributions?.length ? (
                  <p className="nx-card-p">No evidence group contributed to the score.</p>
                ) : (
                  risk.contributions.map((c, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                      <span>{String(c.group ?? "group").replace(/_/g, " ")}</span>
                      <strong>{typeof c.contribution === "number" ? `+${c.contribution.toFixed(1)}` : "—"}{typeof c.weight === "number" ? ` / ${c.weight}` : ""}</strong>
                    </div>
                  ))
                )}
                {risk?.disclaimer && <p className="nx-card-p" style={{ marginTop: 8 }}>{risk.disclaimer}</p>}
              </div>

              <div className="nx-bento nx-bento--soft nx-col-6">
                <span className="nx-tag nx-tag--light">RECOMMENDED ACTIONS</span>
                {!report.recommendedActions?.length ? (
                  <p className="nx-card-p">No specific actions.</p>
                ) : (
                  <ol style={{ paddingLeft: 18, fontSize: 12.5, display: "flex", flexDirection: "column", gap: 6 }}>
                    {report.recommendedActions.map((a, i) => <li key={i}>{actionText(a)}</li>)}
                  </ol>
                )}
              </div>
            </div>

            <div className="nx-bento nx-bento--white">
              <span className="nx-tag nx-tag--light">EVIDENCE FINDINGS ({report.findings?.length ?? 0})</span>
              {!report.findings?.length ? (
                <p className="nx-card-p">No findings: the agents found no warning signs in the evidence available. This is not a guarantee of legitimacy.</p>
              ) : (
                report.findings.map((f) => (
                  <div key={f.findingId} style={{ padding: "12px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, gap: 8 }}>
                      <strong>{f.agent.replace(/_/g, " ")} · {f.indicatorType?.replace(/_/g, " ")}</strong>
                      <span className="nx-tag nx-tag--orange">{f.verification} · {f.origin}</span>
                    </div>
                    {f.excerpt && <p style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>&ldquo;{f.excerpt}&rdquo;</p>}
                    {f.explanation && <p className="nx-card-p">{f.explanation}</p>}
                    {f.sourceRef && <p className="nx-card-p" style={{ fontSize: 10.5 }}>Source: {f.sourceRef}</p>}
                  </div>
                ))
              )}
            </div>

            <div className="nx-grid-12">
              <div className="nx-bento nx-bento--tile nx-col-6">
                <span className="nx-tag nx-tag--light">RELATED SCAM PATTERNS ({report.relatedPatterns?.length ?? 0})</span>
                {!report.relatedPatterns?.length ? (
                  <p className="nx-card-p">No reviewed pattern matched.</p>
                ) : (
                  report.relatedPatterns.map((p) => (
                    <div key={p.patternKey} style={{ fontSize: 12, padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                      <strong>{p.title}</strong> · {p.category.replace(/_/g, " ")} · {p.matchType}
                      {typeof p.similarity === "number" && ` · similarity ${p.similarity.toFixed(2)}`}
                    </div>
                  ))
                )}
                <p className="nx-card-p" style={{ fontSize: 10.5 }}>Similarity measures textual resemblance to reviewed (synthetic-labelled) patterns, not fraud probability.</p>
              </div>

              <div className="nx-bento nx-bento--white nx-col-6">
                <span className="nx-tag nx-tag--light">AGENTS & PROVIDERS</span>
                {(report.agents ?? []).map((a) => (
                  <div key={a.agent} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, padding: "4px 0" }}>
                    <span>{a.agent.replace(/_/g, " ")}</span>
                    <span>{a.state}{a.usedAi ? " · Gemini" : ""}{a.error ? ` · ${a.error}` : ""}</span>
                  </div>
                ))}
                {report.reputation?.verdict && <p className="nx-card-p">Reputation verdict: {report.reputation.verdict}</p>}
              </div>
            </div>

            {!!report.limitations?.length && (
              <div className="nx-bento nx-bento--charcoal">
                <span className="nx-tag">LIMITATIONS</span>
                <ul style={{ paddingLeft: 18, fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
                  {report.limitations.map((l, i) => <li key={i}>{l}</li>)}
                </ul>
              </div>
            )}
          </>
        )}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href={`/incidents?scanId=${encodeURIComponent(scanId)}`} className="nx-btn-dark">
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Start Incident Response</span>
          </Link>
          <Link href={`/investigation/${encodeURIComponent(scanId)}`} className="nx-btn-light"><span>Execution timeline</span></Link>
          {!confirmDelete ? (
            <button type="button" className="nx-btn-light" onClick={() => setConfirmDelete(true)}>
              <span>Delete Investigation</span>
            </button>
          ) : (
            <button type="button" className="nx-btn-dark" disabled={deleting} onClick={() => void handleDelete()}>
              <span style={{ color: "var(--orange)" }}>{deleting ? "Deleting…" : "Confirm Delete"}</span>
            </button>
          )}
        </div>
      </div>
    </AppShell>
  );
}
