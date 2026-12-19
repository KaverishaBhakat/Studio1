"use client";

import React, { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function IntelligencePage() {
  const [query, setQuery] = useState("");
  const [domainInput, setDomainInput] = useState("");
  const [patterns, setPatterns] = useState<Array<Record<string, unknown>>>([]);
  const [indicators, setIndicators] = useState<Array<Record<string, unknown>>>([]);
  const [urlVerdict, setUrlVerdict] = useState<Record<string, unknown> | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void noxisApi
      .getThreatFeed(getSession()?.token)
      .then((res) => setIndicators(res.indicators ?? []))
      .catch(() => setNotice("Threat feed unavailable (backend offline)."));
  }, []);

  const handlePatternSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setNotice("");
    try {
      const res = await noxisApi.searchPatterns(query.trim(), getSession()?.token);
      setPatterns(res.results ?? []);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Pattern search failed.");
    }
  };

  const handleDomainCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim()) return;
    setNotice("");
    try {
      const res = await noxisApi.checkUrl(domainInput.trim(), getSession()?.token);
      setUrlVerdict(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "URL check failed.");
    }
  };

  return (
    <AppShell title="NOXIS Intel">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">03 / NOXIS INTEL</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Understand the threat landscape.</h1>
          <p className="nx-card-p">
            Search reviewed scam patterns and inspect verified threat indicators.
          </p>
        </div>

        {notice && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
          </div>
        )}

        <div className="nx-grid-12">
          <form onSubmit={handlePatternSearch} className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">SEMANTIC PATTERN SEARCH</span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reviewed scam patterns (e.g. recruitment fee)..."
              style={{ height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            <button type="submit" className="nx-btn-dark" style={{ width: "fit-content" }}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>Search Patterns</span>
            </button>
            {patterns.map((p, i) => (
              <div key={i} style={{ fontSize: 12, paddingTop: 6, borderTop: "1px solid #eee" }}>
                <strong>{String(p.title ?? p.patternKey ?? "Pattern")}</strong>
              </div>
            ))}
          </form>

          <form onSubmit={handleDomainCheck} className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">REPUTATION LOOKUP</span>
            <input
              type="url"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="https://example.test"
              style={{ height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            />
            <button type="submit" className="nx-btn-light" style={{ width: "fit-content" }}>
              <span className="nx-btn-light__sq"><Chevron /></span>
              <span>Check Destination</span>
            </button>
            {urlVerdict && (
              <pre style={{ fontSize: 11, background: "#000", color: "#fff", padding: 10, borderRadius: 6, overflowX: "auto" }}>
                {JSON.stringify(urlVerdict, null, 2)}
              </pre>
            )}
          </form>
        </div>

        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">REVIEWED THREAT INDICATORS ({indicators.length})</span>
          {!indicators.length ? (
            <p className="nx-card-p">No reviewed indicators loaded.</p>
          ) : (
            indicators.slice(0, 20).map((ind, idx) => (
              <div key={idx} style={{ padding: "8px 0", borderBottom: "1px solid #eee", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                <span>{String(ind.value ?? ind.domain ?? "Indicator")}</span>
                <span className="nx-tag nx-tag--light">{String(ind.verdict ?? "reviewed")}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
