"use client";

import React, { useState } from "react";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function IdentityAnalysisPage() {
  const [org, setOrg] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const res = await noxisApi.analyzeIdentity(
        {
          claimedOrganization: org.trim(),
          senderEmail: senderEmail.trim() || undefined,
          websiteUrl: websiteUrl.trim() || undefined,
          message: message.trim() || undefined,
        },
        getSession()?.token
      );
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Identity analysis unavailable.");
    }
  };

  return (
    <AppShell title="Digital Identity Consistency">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">05 / IDENTITY CONSISTENCY</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Trust the evidence. Not just the claim.</h1>
          <p className="nx-card-p">
            Compare claimed organizations against sender domains, website URLs, and official references.
          </p>
        </div>

        <div className="nx-grid-12">
          <form onSubmit={handleAnalyze} className="nx-bento nx-bento--white nx-col-6">
            <input
              type="text"
              required
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              placeholder="Claimed organization (e.g. Acme Bank)"
              style={{ height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            <input
              type="email"
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              placeholder="Sender email (optional)"
              style={{ height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            <input
              type="url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="Website URL (optional)"
              style={{ height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Supporting message context..."
              style={{ padding: 12, borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            {error && <p style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
            <button type="submit" className="nx-btn-dark" style={{ width: "fit-content" }}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>Analyze Consistency</span>
            </button>
          </form>

          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">CONSISTENCY RESULT</span>
            {result ? (
              <pre style={{ fontSize: 11.5, whiteSpace: "pre-wrap" }}>
                {JSON.stringify(result, null, 2)}
              </pre>
            ) : (
              <p className="nx-card-p">
                Submit organization details to evaluate sender-domain and website consistency.
              </p>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
