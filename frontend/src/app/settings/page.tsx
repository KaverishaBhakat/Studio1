"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { API_BASE_URL } from "@/lib/api";
import { CONVEX_URL, convexMutation, convexQuery, currentUser, getPrefs, setPrefs, signOut } from "@/lib/auth";

type Lang = "en" | "hi" | "bn";

export default function SettingsPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<string>("");
  const [language, setLanguage] = useState<Lang>("en");
  const [externalAi, setExternalAi] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUsername(currentUser()?.username ?? "");
    const p = getPrefs();
    setLanguage(p.language);
    setExternalAi(p.externalAiDefault);
    void convexQuery<{ role: string; preferredLanguage: Lang | null } | null>("users:me")
      .then((me) => {
        if (!me) return;
        setRole(me.role);
        if (me.preferredLanguage) setLanguage(me.preferredLanguage);
      })
      .catch((e) => setStatus({ kind: "err", text: e instanceof Error ? e.message : "Could not load profile." }));
  }, []);

  const handleSave = async () => {
    setBusy(true);
    setStatus(null);
    setPrefs({ language, externalAiDefault: externalAi });
    try {
      await convexMutation("users:updateProfile", { preferredLanguage: language });
      setStatus({ kind: "ok", text: "Saved to your account." });
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "Save failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Settings">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">11 / SYSTEM SETTINGS</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Workspace configuration.</h1>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">ACCOUNT & LANGUAGE</span>
            <p style={{ fontSize: 12.5 }}>
              Signed in as: <strong>{username || "—"}</strong> {role && <span className="nx-tag nx-tag--light">{role}</span>}
            </p>
            <label style={{ fontSize: 11.5 }}>
              Report & recovery language
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as Lang)}
                style={{ display: "block", marginTop: 6, height: 38, padding: "0 10px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
              >
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="bn">Bengali (bn)</option>
              </select>
            </label>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
              <span>Allow Gemini analysis by default (redacted text only)</span>
              <input type="checkbox" checked={externalAi} onChange={(e) => setExternalAi(e.target.checked)} />
            </label>
            {status && <p style={{ fontSize: 12, color: status.kind === "ok" ? "#111" : "var(--orange)" }}>{status.text}</p>}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="nx-btn-dark" disabled={busy} onClick={() => void handleSave()}>
                <span>{busy ? "Saving…" : "Save Preferences"}</span>
              </button>
              <button
                type="button"
                className="nx-btn-light"
                onClick={() => void signOut().then(() => router.replace("/login"))}
              >
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">PRIVACY & DATA</span>
            <p className="nx-card-p">Sensitive values (OTPs, passwords, card numbers, Aadhaar/PAN, keys) are redacted on the server before anything is stored or sent to AI. This cannot be disabled.</p>
            <p className="nx-card-p">Investigations are retained for 30 days, uploaded images for 24 hours. Delete any investigation from its report; deletion cascades to findings, events and images.</p>
            <p className="nx-card-p">Connected browsers: <Link href="/protection" style={{ fontWeight: 600 }}>manage devices →</Link></p>
          </div>

          <div className="nx-bento nx-bento--tile nx-col-12">
            <span className="nx-tag nx-tag--light">SYSTEM</span>
            <p className="nx-card-p">NOXIS Core: <code>{API_BASE_URL}</code></p>
            <p className="nx-card-p">Convex: <code>{CONVEX_URL || "not configured"}</code></p>
            <p className="nx-card-p">Authentication: Convex Auth (username + password). Sessions are stored in this tab only.</p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
