"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { noxisApi, ScanFinding } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function TrustReportPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const scanId = params?.id ?? "";
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [findings, setFindings] = useState<ScanFinding[]>([]);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!scanId) return;
    const token = getSession()?.token;
    void Promise.all([
      noxisApi.getScanReport(scanId, token),
      noxisApi.getScanFindings(scanId, token),
    ])
      .then(([rep, f]) => {
        setReport(rep.report ?? null);
        setFindings(f.findings ?? []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Report unavailable.");
      });
  }, [scanId]);

  const handleDelete = async () => {
    try {
      await noxisApi.deleteScan(scanId, getSession()?.token);
      router.push("/history");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const risk = (report?.risk ?? {}) as { score?: number | null; band?: string; coverage?: number; policyVersion?: string };

  return (
    <AppShell title={`Trust Report // ${scanId}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark" style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <p className="nx-eyebrow">TRUST REPORT / {scanId}</p>
            <h1 className="nx-h2" style={{ marginBottom: 4 }}>Risk, explained.</h1>
            <p className="nx-card-p">
              Deterministic risk indicator (not a calibrated fraud probability).
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 38, fontWeight: 700, color: "var(--orange)" }}>
              {risk.score !== undefined && risk.score !== null ? `${risk.score}/100` : "—"}
            </div>
            <span className="nx-tag">{risk.band ?? "UNKNOWN"}</span>
          </div>
        </div>

        {error && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12.5 }}>{error}</p>
          </div>
        )}

        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">EVIDENCE FINDINGS ({findings.length})</span>
          {!findings.length ? (
            <p className="nx-card-p">No findings available for this report.</p>
          ) : (
            findings.map((f) => (
              <div key={f.findingId} style={{ padding: "12px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                  <strong>{f.agent} · {f.verification ?? "heuristic"}</strong>
                  <span className="nx-tag nx-tag--orange">{f.severity}</span>
                </div>
                <p style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{f.excerpt}</p>
                {f.explanation && <p className="nx-card-p">{f.explanation}</p>}
              </div>
            ))
          )}
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href={`/incidents?scanId=${encodeURIComponent(scanId)}`} className="nx-btn-dark">
            <span>Start Incident Response</span>
          </Link>
          {!confirmDelete ? (
            <button type="button" className="nx-btn-light" onClick={() => setConfirmDelete(true)}>
              <span>Delete Investigation</span>
            </button>
          ) : (
            <button type="button" className="nx-btn-dark" onClick={() => void handleDelete()}>
              <span style={{ color: "var(--orange)" }}>Confirm Delete</span>
            </button>
          )}
        </div>
      </div>
    </AppShell>
  );
}
