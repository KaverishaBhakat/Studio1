"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi } from "@/lib/api";
import { convexQuery } from "@/lib/auth";

interface Device {
  sessionId: string;
  scopes: string[];
  label?: string;
  createdAt: number;
  expiresAt: number;
  revokedAt?: number;
}

export default function ProtectionCenterPage() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setError("");
    convexQuery<Device[]>("extension:mySessions")
      .then(setDevices)
      .catch((err) => setError(errorMessage(err, "Could not load devices.")));
  }, []);

  useEffect(load, [load]);

  const revoke = async (sid: string) => {
    setBusy(sid);
    try {
      await noxisApi.revokeDevice(sid);
      load();
    } catch (err) {
      setError(errorMessage(err, "Revoke failed."));
    } finally {
      setBusy(null);
    }
  };

  const now = Date.now();
  const active = (devices ?? []).filter((d) => !d.revokedAt && d.expiresAt > now);
  const inactive = (devices ?? []).filter((d) => d.revokedAt || d.expiresAt <= now);

  return (
    <AppShell title="NOXIS Shield">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">07 / NOXIS SHIELD</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Defense beyond the dashboard.</h1>
          <p className="nx-card-p">
            Blocklists and protection history stay inside the extension (Chrome MV3). This website cannot read extension storage; it only manages which browsers are connected to your account.
          </p>
          <Link href="/extension" className="nx-btn-dark" style={{ width: "fit-content" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Install & connect NOXIS Shield</span>
          </Link>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={load}><span>Retry</span></button>
          </div>
        )}

        <div className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">CONNECTED BROWSERS ({active.length})</span>
          {devices === null ? (
            <p className="nx-card-p">Loading…</p>
          ) : !active.length ? (
            <p className="nx-card-p">No connected browsers. Open NOXIS Shield and choose Connect Account.</p>
          ) : (
            active.map((d) => (
              <div key={d.sessionId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid rgba(17,17,17,0.08)", gap: 10, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{d.label || "NOXIS Shield"} <span style={{ color: "#888", fontWeight: 400 }}>· {d.sessionId.slice(0, 8)}…</span></div>
                  <div style={{ fontSize: 10.5, color: "#666" }}>
                    Connected {new Date(d.createdAt).toLocaleString()} · expires {new Date(d.expiresAt).toLocaleDateString()} · scopes {d.scopes.join(", ")}
                  </div>
                </div>
                <button type="button" className="nx-btn-light" disabled={busy === d.sessionId} onClick={() => void revoke(d.sessionId)}>
                  <span>{busy === d.sessionId ? "Revoking…" : "Revoke"}</span>
                </button>
              </div>
            ))
          )}
          {!!inactive.length && (
            <details style={{ fontSize: 11.5, color: "#666" }}>
              <summary>{inactive.length} revoked or expired session(s)</summary>
              {inactive.map((d) => (
                <div key={d.sessionId}>{d.label || "NOXIS Shield"} · {d.sessionId.slice(0, 8)}… · {d.revokedAt ? `revoked ${new Date(d.revokedAt).toLocaleString()}` : "expired"}</div>
              ))}
            </details>
          )}
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">DNR ENFORCEMENT</span>
            <h2 className="nx-card-h">Browser-level blocking</h2>
            <p className="nx-card-p">Chrome Declarative Net Request rules block your personal blocklist and reviewer-approved feed indicators, even when NOXIS Core is offline.</p>
          </div>
          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">LINK INSPECTION</span>
            <h2 className="nx-card-h">Smart mode</h2>
            <p className="nx-card-p">Checks external links you click on web pages and warns on available evidence. It does not check every navigation (typed URLs, redirects and other apps are not covered).</p>
          </div>
          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">OFFLINE</span>
            <h2 className="nx-card-h">Local rules keep working</h2>
            <p className="nx-card-p">Installed rules keep blocking offline. New lookups show &ldquo;unknown&rdquo; until NOXIS Core is reachable; a failed lookup is never shown as safe.</p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
