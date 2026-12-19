"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { noxisApi, ScanSummary } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function HistoryPage() {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void noxisApi
      .listScans(getSession()?.token)
      .then((res) => setScans(res.page ?? []))
      .catch((err) => setError(err instanceof Error ? err.message : "History unavailable."));
  }, []);

  const filtered = scans.filter((s) =>
    (s.redactedInput ?? s.scanId).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppShell title="Investigation Archive">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">09 / ARCHIVE</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Your intelligence archive.</h1>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter investigations..."
            style={{
              height: 38,
              padding: "0 12px",
              borderRadius: 6,
              border: "1px solid #303030",
              background: "#000",
              color: "#fff",
              fontFamily: "var(--mono)",
            }}
          />
        </div>

        {error && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
          </div>
        )}

        <div className="nx-bento nx-bento--white">
          {!filtered.length ? (
            <p className="nx-card-p">NO RECORDS FOUND — Start with something suspicious.</p>
          ) : (
            filtered.map((s) => (
              <div
                key={s.scanId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "10px 0",
                  borderBottom: "1px solid rgba(17,17,17,0.08)",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {s.redactedInput?.slice(0, 72) || s.scanId}
                  </div>
                  <div style={{ fontSize: 10.5, color: "#666" }}>
                    {s.inputType.toUpperCase()} · {s.status}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12, fontSize: 11.5, fontWeight: 600 }}>
                  <Link href={`/investigation/${encodeURIComponent(s.scanId)}`}>Room</Link>
                  <Link href={`/reports/${encodeURIComponent(s.scanId)}`}>Report →</Link>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
