"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { ApiError, errorMessage, noxisApi, ScanSummary } from "@/lib/api";
import { getPrefs } from "@/lib/auth";

export default function DashboardPage() {
  const router = useRouter();
  const [quickInput, setQuickInput] = useState("");
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setApiNotice(null);
    try {
      const res = await noxisApi.listScans(null, 50);
      setScans(res.page ?? []);
    } catch (err) {
      setApiNotice(err instanceof ApiError ? err.message : "NOXIS Core is unreachable.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleQuickScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    setSubmitting(true);
    try {
      const isUrl = /^https?:\/\//i.test(quickInput.trim());
      const prefs = getPrefs();
      const created = await noxisApi.createScan({
        inputType: isUrl ? "url" : "text",
        text: quickInput.trim(),
        preferredLanguage: prefs.language,
        consent: { externalAi: prefs.externalAiDefault, externalImage: false, reputationLookup: true },
      });
      router.push(`/investigation/${encodeURIComponent(created.scanId)}`);
    } catch (err) {
      setApiNotice(errorMessage(err, "Could not launch investigation"));
      setSubmitting(false);
    }
  };

  const completedCount = scans.filter((s) => s.status === "completed").length;
  const highRiskCount = scans.filter((s) => ["high", "critical"].includes(String(s.riskBand ?? "").toLowerCase())).length;

  return (
    <AppShell title="Command Center">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">01 / COMMAND CENTER</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Your digital defense.</h1>
          <p className="nx-card-p">Something feels suspicious? Investigate it.</p>

          <form onSubmit={handleQuickScan} style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder="Paste suspicious URL, message, or recruitment text..."
              style={{
                flex: 1,
                minWidth: 240,
                height: 44,
                padding: "0 14px",
                borderRadius: 8,
                border: "1px solid #303030",
                background: "#000",
                color: "#fff",
                fontFamily: "var(--mono)",
                fontSize: 12.5,
              }}
            />
            <button type="submit" className="nx-btn-dark" disabled={submitting}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{submitting ? "Launching..." : "Investigate"}</span>
            </button>
          </form>
        </div>

        {apiNotice && (
          <div
            className="nx-bento nx-bento--charcoal"
            style={{ borderColor: "rgba(240,65,0,0.5)", flexDirection: "row", alignItems: "center" }}
          >
            <span style={{ fontSize: 12 }}>{apiNotice}</span>
            <button type="button" className="nx-btn-light" onClick={() => void loadData()}>
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Metrics Bento */}
        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">RECENT INVESTIGATIONS (LAST 50)</span>
            <p style={{ fontSize: 32, fontWeight: 700 }}>{scans.length}</p>
          </div>
          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--orange">HIGH-RISK FINDINGS</span>
            <p style={{ fontSize: 32, fontWeight: 700 }}>{highRiskCount}</p>
          </div>
          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">COMPLETED</span>
            <p style={{ fontSize: 32, fontWeight: 700 }}>{completedCount}</p>
          </div>
        </div>

        {/* Recent Investigations + Ecosystem Cards */}
        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-8">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="nx-tag nx-tag--light">RECENT INVESTIGATIONS</span>
              <Link href="/history" style={{ fontSize: 11.5, fontWeight: 600 }}>Archive →</Link>
            </div>
            {loading ? (
              <p className="nx-card-p">SYSTEM / INITIALIZING — Awaiting intelligence...</p>
            ) : !scans.length ? (
              <p className="nx-card-p">NO RECORDS FOUND — Start with something suspicious.</p>
            ) : (
              scans.slice(0, 5).map((s) => (
                <div
                  key={s.scanId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px 0",
                    borderBottom: "1px solid rgba(17,17,17,0.08)",
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {s.redactedInput?.slice(0, 64) || s.scanId}
                    </div>
                    <div style={{ fontSize: 10.5, color: "#666" }}>
                      {s.inputType.toUpperCase()} · {s.status}{s.riskBand ? ` · ${s.riskBand}` : ""}{s.createdAt ? ` · ${new Date(s.createdAt).toLocaleString()}` : ""}
                    </div>
                  </div>
                  <Link href={`/reports/${encodeURIComponent(s.scanId)}`} style={{ fontSize: 11.5, fontWeight: 600 }}>
                    Open Report →
                  </Link>
                </div>
              ))
            )}
          </div>

          <div className="nx-bento nx-bento--dark nx-col-4">
            <span className="nx-tag nx-tag--orange">NOXIS SHIELD</span>
            <h2 className="nx-card-h">Browser Defense</h2>
            <p className="nx-card-p">
              Personal blocklists and DNR rules run locally in Chrome MV3.
            </p>
            <Link href="/protection" style={{ fontSize: 12, fontWeight: 600, color: "var(--orange)" }}>
              Open Protection Center →
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
