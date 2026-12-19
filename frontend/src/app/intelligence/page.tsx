"use client";

import React, { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi, PatternMatch, UrlCheckResult } from "@/lib/api";

const CATEGORIES = ["", "job_scam", "banking_scam", "credential_harvesting", "digital_arrest", "fake_customer_support", "fake_delivery", "impersonation", "investment_scam", "loan_scam", "lottery_scam", "phishing", "qr_scam"];

type FeedItem = { indicatorId: string; target: string; scope: string; verdict: string; synthetic?: boolean; source?: string };

function srcLabel(s: PatternMatch["source"]): string {
  if (!s) return "unknown source";
  if (typeof s === "string") return s;
  return String(s.name ?? s.title ?? s.kind ?? "source") + (s.synthetic ? " (synthetic)" : "");
}

export default function IntelligencePage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [useVector, setUseVector] = useState(true);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<{ vector: PatternMatch[]; exact: PatternMatch[]; vectorStatus: string; note?: string } | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [urlVerdict, setUrlVerdict] = useState<UrlCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [feed, setFeed] = useState<{ version: number; add: FeedItem[] } | null>(null);
  const [feedFilter, setFeedFilter] = useState<"all" | "synthetic" | "real">("all");
  const [notice, setNotice] = useState("");

  const loadFeed = () =>
    noxisApi
      .getThreatFeed(0)
      .then((r) => setFeed({ version: r.version, add: r.add }))
      .catch((err) => setNotice(`Threat feed unavailable: ${errorMessage(err)}`));

  useEffect(() => {
    void loadFeed();
  }, []);

  const handlePatternSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 3) {
      setNotice("Enter at least 3 characters.");
      return;
    }
    setNotice("");
    setSearching(true);
    try {
      const r = await noxisApi.searchPatterns(query.trim(), { category: category || undefined, externalAi: useVector });
      setResult({ vector: r.vector ?? [], exact: r.exact ?? [], vectorStatus: r.vectorStatus, note: r.note as string | undefined });
    } catch (err) {
      setNotice(errorMessage(err, "Pattern search failed."));
    } finally {
      setSearching(false);
    }
  };

  const handleUrlCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setNotice("");
    setChecking(true);
    try {
      setUrlVerdict(await noxisApi.checkUrl(urlInput.trim()));
    } catch (err) {
      setUrlVerdict(null);
      setNotice(errorMessage(err, "URL check failed."));
    } finally {
      setChecking(false);
    }
  };

  const items = (feed?.add ?? []).filter((i) => feedFilter === "all" || (feedFilter === "synthetic" ? i.synthetic : !i.synthetic));
  const inputStyle: React.CSSProperties = { height: 38, padding: "0 12px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" };

  return (
    <AppShell title="NOXIS Intel">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">03 / NOXIS INTEL</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Understand the threat landscape.</h1>
          <p className="nx-card-p">Search reviewed scam patterns (Convex Vector Search + exact match) and inspect reviewer-approved threat indicators.</p>
        </div>

        {notice && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
          </div>
        )}

        <div className="nx-grid-12">
          <form onSubmit={(e) => void handlePatternSearch(e)} className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">SEMANTIC PATTERN SEARCH</span>
            <input type="text" aria-label="Pattern query" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. pay registration fee for internship offer" style={inputStyle} />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
              <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c ? c.replace(/_/g, " ") : "All categories"}</option>)}
              </select>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={useVector} onChange={(e) => setUseVector(e.target.checked)} />
                Semantic (sends redacted query to Gemini embeddings)
              </label>
            </div>
            <button type="submit" className="nx-btn-dark" disabled={searching} style={{ width: "fit-content" }}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{searching ? "Searching…" : "Search Patterns"}</span>
            </button>
            {result && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {result.vectorStatus.startsWith("embedding_unavailable") ? (
                  <p role="status" style={{ fontSize: 12, color: "var(--orange)" }}>
                    Semantic search is unavailable right now (the Gemini embedding service returned an error). Showing exact matches only.
                  </p>
                ) : (
                  <p className="nx-card-p" style={{ fontSize: 10.5 }}>Vector search: {result.vectorStatus}</p>
                )}
                {[...result.vector.map((p) => ({ ...p, how: "semantic" })), ...result.exact.map((p) => ({ ...p, how: "exact" }))].length === 0 ? (
                  <p className="nx-card-p">No reviewed pattern matched.</p>
                ) : (
                  [...result.vector.map((p) => ({ ...p, how: "semantic" })), ...result.exact.map((p) => ({ ...p, how: "exact" }))].map((p, i) => (
                    <div key={`${p.patternKey}-${i}`} style={{ fontSize: 12, paddingTop: 6, borderTop: "1px solid #eee" }}>
                      <strong>{p.title}</strong> <span className="nx-tag nx-tag--light">{p.how}</span>
                      <div style={{ color: "#555", fontSize: 11 }}>
                        {String(p.category).replace(/_/g, " ")}
                        {typeof p.similarity === "number" ? ` · similarity ${p.similarity.toFixed(3)}` : ""} · {p.verified ? "reviewed" : "unreviewed"}{p.synthetic ? " · SYNTHETIC" : ""} · source: {srcLabel(p.source)}
                      </div>
                    </div>
                  ))
                )}
                {result.note && <p className="nx-card-p" style={{ fontSize: 10.5 }}>{result.note}</p>}
              </div>
            )}
          </form>

          <form onSubmit={(e) => void handleUrlCheck(e)} className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">REPUTATION LOOKUP</span>
            <input type="text" aria-label="URL" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="https://example.test/login" style={inputStyle} />
            <button type="submit" className="nx-btn-light" disabled={checking} style={{ width: "fit-content" }}>
              <span>{checking ? "Checking…" : "Check Destination"}</span>
            </button>
            <p className="nx-card-p" style={{ fontSize: 10.5 }}>The URL is never visited. Only its normalized form (query string redacted) is sent to Google Safe Browsing.</p>
            {urlVerdict && (
              <div style={{ background: "#000", color: "#fff", padding: 12, borderRadius: 8, fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <div>
                  <strong style={{ color: urlVerdict.verdict === "VERIFIED_MALICIOUS" || urlVerdict.verdict === "SUSPICIOUS" ? "var(--orange)" : "#fff" }}>
                    {urlVerdict.verdict.replace(/_/g, " ")}
                  </strong>{" "}
                  · action {urlVerdict.enforcement.action} · provider {urlVerdict.providerStatus} · {urlVerdict.latencyMs} ms
                </div>
                <div style={{ color: "#bbb" }}>{urlVerdict.normalizedUrl}</div>
                {urlVerdict.evidence.map((ev) => (
                  <div key={ev.evidenceId} style={{ color: "#ddd" }}>
                    · [{ev.kind}] {ev.source}: {ev.detail}{ev.synthetic ? " (synthetic fixture)" : ""}
                  </div>
                ))}
                <div style={{ color: "#a09fa3", fontSize: 11 }}>{urlVerdict.notice}</div>
              </div>
            )}
          </form>
        </div>

        <div className="nx-bento nx-bento--white">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <span className="nx-tag nx-tag--light">REVIEWED THREAT INDICATORS ({items.length}) · FEED v{feed?.version ?? "—"}</span>
            <select aria-label="Source filter" value={feedFilter} onChange={(e) => setFeedFilter(e.target.value as typeof feedFilter)} style={inputStyle}>
              <option value="all">All sources</option>
              <option value="real">Non-synthetic only</option>
              <option value="synthetic">Synthetic fixtures only</option>
            </select>
          </div>
          {!feed ? (
            <p className="nx-card-p">Loading…</p>
          ) : !items.length ? (
            <p className="nx-card-p">No reviewer-approved indicators. Only approved indicators are published; AI suspicion alone never creates one.</p>
          ) : (
            items.slice(0, 50).map((ind) => (
              <div key={ind.indicatorId} style={{ padding: "8px 0", borderBottom: "1px solid #eee", fontSize: 12, display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{ind.target} <span style={{ color: "#777" }}>({ind.scope})</span></span>
                <span>
                  <span className="nx-tag nx-tag--light">{ind.verdict}</span>
                  {ind.synthetic && <span className="nx-tag nx-tag--orange" style={{ marginLeft: 6 }}>SYNTHETIC</span>}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
