"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi } from "@/lib/api";

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

export default function ExtensionInstallPage() {
  const [challenge, setChallenge] = useState<string | null>(null);
  const [label, setLabel] = useState("Chrome · NOXIS Shield");
  const [code, setCode] = useState<{ pairingCode: string; expiresAt: number } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [linked, setLinked] = useState<null | { ok: boolean; error: string | null }>(null);

  useEffect(() => {
    // NOXIS Shield's content script reports the pairing outcome back to this page.
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; ok?: boolean; error?: string | null };
      if (d?.type === "NOXIS_PAIRING_RESULT") setLinked({ ok: Boolean(d.ok), error: d.error ?? null });
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("pair");
    if (c && CHALLENGE_RE.test(c)) setChallenge(c);
  }, []);

  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => setRemaining(Math.max(0, Math.round((code.expiresAt - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [code]);

  const approve = async () => {
    if (!challenge) return;
    setBusy(true);
    setError("");
    try {
      const res = await noxisApi.createPairingCode(challenge, label.trim().slice(0, 60) || undefined);
      setCode(res);
      setRemaining(Math.round((res.expiresAt - Date.now()) / 1000));
      // NOXIS Shield's content script listens on this origin only and checks the challenge
      // matches the one it generated; the code is useless without the extension's PKCE verifier.
      window.postMessage({ type: "NOXIS_PAIRING_CODE", pairingCode: res.pairingCode, challenge }, window.location.origin);
    } catch (err) {
      setError(errorMessage(err, "Could not create a pairing code."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Install NOXIS Shield">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {challenge && (
          <div className="nx-bento nx-bento--dark" style={{ borderColor: "var(--orange)" }}>
            <p className="nx-eyebrow">CONNECT ACCOUNT</p>
            <h1 className="nx-h2" style={{ marginBottom: 4 }}>Connect NOXIS Shield to your account?</h1>
            <p className="nx-card-p">
              The extension will be able to check URLs, read the reviewed threat feed and create investigations as you. It cannot read your reports or incidents. You can revoke it any time in the Protection Center.
            </p>
            {!code ? (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  aria-label="Device name"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  style={{ height: 40, padding: "0 12px", borderRadius: 7, border: "1px solid #303030", background: "#000", color: "#fff", fontFamily: "var(--mono)", minWidth: 240 }}
                />
                <button type="button" className="nx-btn-dark" disabled={busy} onClick={() => void approve()}>
                  <span className="nx-btn-dark__sq"><Chevron /></span>
                  <span>{busy ? "Approving…" : "Approve connection"}</span>
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {linked?.ok ? (
                  <p style={{ fontSize: 13, fontWeight: 600 }}>NOXIS Shield is connected to your account. You can close this tab.</p>
                ) : (
                  <p style={{ fontSize: 12 }}>
                    {linked?.error ? `Automatic connection failed (${linked.error}). ` : "Approved. NOXIS Shield should connect automatically. "}
                    If it does not, enter this one-time code in the extension popup:
                  </p>
                )}
                <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "0.2em", color: "var(--orange)" }}>{code.pairingCode}</div>
                <p className="nx-card-p">{remaining > 0 ? `Expires in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")} · single use` : "Expired. Reopen Connect Account in the extension."}</p>
                <Link href="/protection" style={{ fontSize: 12, fontWeight: 600, color: "var(--orange)" }}>View connected browsers →</Link>
              </div>
            )}
            {error && <p role="alert" style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
          </div>
        )}

        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">NOXIS SHIELD / MANIFEST V3</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Install NOXIS Shield.</h1>
          <p className="nx-card-p">Load the built Chrome Manifest V3 extension from <code>extension/dist/</code>, then connect it to this account.</p>
          <a
            href="https://github.com/KaverishaBhakat/Studio1/tree/main/extension"
            target="_blank"
            rel="noopener noreferrer"
            className="nx-btn-dark"
            style={{ width: "fit-content" }}
          >
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Open Extension on GitHub</span>
          </a>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">01 / BUILD</span>
            <pre style={{ background: "#000", color: "#fff", padding: 12, borderRadius: 8, fontSize: 12, whiteSpace: "pre-wrap" }}>cd extension{"\n"}npm install{"\n"}npm run build</pre>
          </div>
          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">02 / LOAD UNPACKED</span>
            <p className="nx-card-p">
              Open <code>chrome://extensions</code>, enable <strong>Developer mode</strong>, click <strong>Load unpacked</strong> and select <code>extension/dist</code>. Pin NOXIS Shield.
            </p>
          </div>
          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">03 / CONNECT</span>
            <p className="nx-card-p">
              In the extension popup choose <strong>Connect Account</strong>. This page opens; approve the connection. Pairing uses a one-time, 10-minute code bound to a secret that never leaves the extension.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
