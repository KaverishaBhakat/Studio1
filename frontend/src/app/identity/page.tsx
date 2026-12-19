"use client";

import React, { useState } from "react";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi } from "@/lib/api";

type Result = Awaited<ReturnType<typeof noxisApi.analyzeIdentity>>;

const VERDICT: Record<string, { label: string; color: string }> = {
  CONSISTENT: { label: "Consistent with official references", color: "#111" },
  MISMATCH_DETECTED: { label: "Mismatch detected", color: "var(--orange)" },
  INSUFFICIENT_EVIDENCE: { label: "Insufficient evidence", color: "#666" },
};

export default function IdentityAnalysisPage() {
  const [org, setOrg] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!message.trim() && !senderEmail.trim() && !websiteUrl.trim()) {
      setError("Provide at least a sender email, a link or the message text.");
      return;
    }
    setBusy(true);
    try {
      setResult(
        await noxisApi.analyzeIdentity({
          claimedOrganization: org.trim() || undefined,
          senderEmail: senderEmail.trim() || undefined,
          links: websiteUrl.trim() ? [websiteUrl.trim()] : [],
          text: message.trim(),
        })
      );
    } catch (err) {
      setResult(null);
      setError(errorMessage(err, "Identity analysis unavailable."));
    } finally {
      setBusy(false);
    }
  };

  const field: React.CSSProperties = { width: "100%", marginTop: 6, height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" };
  const v = result ? VERDICT[result.status] ?? { label: result.status, color: "#111" } : null;

  return (
    <AppShell title="Digital Identity Consistency">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">05 / IDENTITY CONSISTENCY</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Trust the evidence. Not just the claim.</h1>
          <p className="nx-card-p">Compares a claimed organisation with sender and link domains against a small reviewed list of official domains. This is a consistency check, not identity verification.</p>
        </div>

        <div className="nx-grid-12">
          <form onSubmit={(e) => void handleAnalyze(e)} className="nx-bento nx-bento--white nx-col-6" style={{ gap: 10 }}>
            <label style={{ fontSize: 11.5, fontWeight: 600 }}>Claimed organisation<input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="e.g. State Bank of India" style={field} /></label>
            <label style={{ fontSize: 11.5, fontWeight: 600 }}>Sender email<input value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} placeholder="hr@company.example" style={field} /></label>
            <label style={{ fontSize: 11.5, fontWeight: 600 }}>Link in the message<input value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://company.example/careers" style={field} /></label>
            <label style={{ fontSize: 11.5, fontWeight: 600 }}>
              Message text (optional)
              <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} style={{ ...field, height: "auto", padding: 10 }} />
            </label>
            {error && <p role="alert" style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
            <button type="submit" className="nx-btn-dark" disabled={busy} style={{ width: "fit-content" }}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{busy ? "Analysing…" : "Analyse Consistency"}</span>
            </button>
          </form>

          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">RESULT</span>
            {!result || !v ? (
              <p className="nx-card-p">Results appear here.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
                <strong style={{ fontSize: 16, color: v.color }}>{v.label}</strong>
                {!!result.claimedOrganizations?.length && (
                  <span>Recognised organisation: {result.claimedOrganizations.map((c) => `${c.organization} (official: ${c.officialDomains.join(", ")})`).join("; ")}</span>
                )}
                <span>Sender domains: {result.senderDomains?.join(", ") || "—"}</span>
                <span>Link domains: {result.linkedDomains?.join(", ") || "—"}</span>
                {result.findings?.map((f, i) => (
                  <div key={i} style={{ padding: "6px 0", borderTop: "1px solid rgba(17,17,17,0.1)" }}>
                    <strong>{f.indicatorType?.replace(/_/g, " ")}</strong>
                    {f.explanation && <div>{f.explanation}</div>}
                  </div>
                ))}
                <p className="nx-card-p" style={{ fontSize: 10.5 }}>{result.note}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
