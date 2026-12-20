"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { API_BASE_URL, noxisApi } from "@/lib/api";
import { CONVEX_URL, convexMutation, convexQuery, currentUser, getPrefs, refreshProfile, setPrefs, signOut } from "@/lib/auth";

type Lang = "en" | "hi" | "bn";

export default function SettingsPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<string>("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [profileStatus, setProfileStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [language, setLanguage] = useState<Lang>("en");
  const [externalAi, setExternalAi] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [memoryConfirm, setMemoryConfirm] = useState(false);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memoryStatus, setMemoryStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [geniffyState, setGeniffyState] = useState<{
    enabled: boolean;
    space: string;
    briefing: string;
    memories: Array<{ id: number | null; text: string }>;
  } | null>(null);
  const [correctId, setCorrectId] = useState<string>("");
  const [correctText, setCorrectText] = useState("");

  useEffect(() => {
    setUsername(currentUser()?.username ?? "");
    const p = getPrefs();
    setLanguage(p.language);
    setExternalAi(p.externalAiDefault);
    void convexQuery<{ role: string; name: string | null; username: string | null; email: string | null; preferredLanguage: Lang | null } | null>("users:me")
      .then((me) => {
        if (!me) return;
        setRole(me.role);
        setName(me.name ?? "");
        setEmail(me.email ?? "");
        if (me.username) setUsername(me.username);
        if (me.preferredLanguage) setLanguage(me.preferredLanguage);
      })
      .catch((e) => setStatus({ kind: "err", text: e instanceof Error ? e.message : "Could not load profile." }));
    void noxisApi
      .getMemory()
      .then((m) => setGeniffyState(m))
      .catch(() => {
        // Core may be offline; Convex memory controls still work.
      });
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

  const handleProfileSave = async () => {
    setProfileBusy(true);
    setProfileStatus(null);
    try {
      await convexMutation("users:updateProfile", { name, email });
      await refreshProfile();
      setProfileStatus({ kind: "ok", text: "Profile updated." });
    } catch (e) {
      setProfileStatus({ kind: "err", text: e instanceof Error ? e.message : "Update failed." });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleResetProfileMemory = async () => {
    setMemoryBusy(true);
    setMemoryStatus(null);
    try {
      await convexMutation("users:correctMemory", { resetProfile: true });
      setPrefs({ language: "en", externalAiDefault: false });
      setName("");
      setEmail("");
      setLanguage("en");
      setExternalAi(false);
      await refreshProfile();
      setMemoryStatus({ kind: "ok", text: "Stored profile memory and local preferences reset." });
    } catch (e) {
      setMemoryStatus({ kind: "err", text: e instanceof Error ? e.message : "Reset failed." });
    } finally {
      setMemoryBusy(false);
    }
  };

  const handleForgetMe = async () => {
    setMemoryBusy(true);
    setMemoryStatus(null);
    try {
      let totalScans = 0;
      let totalIncidents = 0;
      let totalSessions = 0;
      let hasMore = true;
      while (hasMore) {
        const res = await convexMutation<{
          deletedScans: number;
          deletedIncidents: number;
          deletedSessions: number;
          hasMore: boolean;
        }>("users:forgetMe", {});
        totalScans += res.deletedScans;
        totalIncidents += res.deletedIncidents;
        totalSessions += res.deletedSessions;
        hasMore = res.hasMore;
      }
      const geniffyRes = await noxisApi.forgetMemory().catch(() => null);
      setPrefs({ language: "en", externalAiDefault: false });
      setName("");
      setEmail("");
      setLanguage("en");
      setExternalAi(false);
      setMemoryConfirm(false);
      setGeniffyState((prev) => (prev ? { ...prev, briefing: "", memories: [] } : prev));
      await refreshProfile();
      setMemoryStatus({
        kind: "ok",
        text: `Erased ${totalScans} investigation(s), ${totalIncidents} incident(s), ${totalSessions} device session(s)${geniffyRes?.ok ? `, and Geniffy space ${geniffyRes.space}` : ""}.`,
      });
    } catch (e) {
      setMemoryStatus({ kind: "err", text: e instanceof Error ? e.message : "Erasure failed." });
    } finally {
      setMemoryBusy(false);
    }
  };

  const handleCorrectGeniffyMemory = async () => {
    const idNum = Number(correctId);
    if (!Number.isInteger(idNum) || idNum <= 0 || !correctText.trim()) return;
    setMemoryBusy(true);
    setMemoryStatus(null);
    try {
      const res = await noxisApi.correctMemory(idNum, correctText.trim());
      if (!res.ok) throw new Error(res.reason || "Could not correct Geniffy memory.");
      setCorrectId("");
      setCorrectText("");
      const updated = await noxisApi.getMemory().catch(() => null);
      if (updated) setGeniffyState(updated);
      setMemoryStatus({ kind: "ok", text: `Corrected Geniffy memory #${idNum}.` });
    } catch (e) {
      setMemoryStatus({ kind: "err", text: e instanceof Error ? e.message : "Correction failed." });
    } finally {
      setMemoryBusy(false);
    }
  };

  const fieldStyle: React.CSSProperties = { display: "block", width: "100%", marginTop: 6, height: 38, padding: "0 10px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" };

  return (
    <AppShell title="Settings">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">11 / SYSTEM SETTINGS</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Workspace configuration.</h1>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-12">
            <span className="nx-tag nx-tag--light">PROFILE</span>
            <p style={{ fontSize: 12.5 }}>Username: <strong>{username || "—"}</strong> <span className="nx-card-p">(used to sign in, together with your email)</span></p>
            {!email && <p style={{ fontSize: 12, color: "var(--orange)" }}>Add an email address so you can sign in with it.</p>}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
              <label style={{ fontSize: 11.5 }}>
                Full name
                <input type="text" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={fieldStyle} />
              </label>
              <label style={{ fontSize: 11.5 }}>
                Email
                <input type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} style={fieldStyle} />
              </label>
            </div>
            {profileStatus && <p role="status" style={{ fontSize: 12, color: profileStatus.kind === "ok" ? "#111" : "var(--orange)" }}>{profileStatus.text}</p>}
            <button type="button" className="nx-btn-dark" disabled={profileBusy || !name.trim() || !email.trim()} onClick={() => void handleProfileSave()} style={{ width: "fit-content" }}>
              <span>{profileBusy ? "Saving…" : "Save Profile"}</span>
            </button>
          </div>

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

          <div className="nx-bento nx-bento--white nx-col-12">
            <span className="nx-tag nx-tag--orange">MEMORY &amp; FORGET ME</span>
            <p className="nx-card-p">
              Correct your stored profile memory above, reset optional profile fields &amp; local preferences, or permanently erase all investigations, findings, reports, incidents, and paired browser sessions.
            </p>
            {memoryStatus && (
              <p role="status" style={{ fontSize: 12, color: memoryStatus.kind === "ok" ? "#111" : "var(--orange)" }}>
                {memoryStatus.text}
              </p>
            )}
            {geniffyState?.enabled && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 8, background: "#f7f7f7", border: "1px solid #e5e5e5" }}>
                <p style={{ fontSize: 12 }}>
                  Geniffy space: <code>{geniffyState.space}</code> · {geniffyState.memories.length} stored memory item(s)
                </p>
                {!!geniffyState.memories.length && (
                  <div style={{ display: "grid", gridTemplateColumns: "140px 1fr auto", gap: 8, alignItems: "center" }}>
                    <select
                      aria-label="Select Geniffy memory to correct"
                      value={correctId}
                      onChange={(e) => setCorrectId(e.target.value)}
                      style={{ height: 36, padding: "0 8px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12 }}
                    >
                      <option value="">Select memory…</option>
                      {geniffyState.memories.filter((m) => m.id != null).map((m) => (
                        <option key={String(m.id)} value={String(m.id)}>
                          #{m.id}: {m.text.slice(0, 32)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Corrected fact (redacted before saving)…"
                      value={correctText}
                      onChange={(e) => setCorrectText(e.target.value)}
                      style={{ height: 36, padding: "0 10px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12 }}
                    />
                    <button
                      type="button"
                      className="nx-btn-light"
                      disabled={memoryBusy || !correctId || !correctText.trim()}
                      onClick={() => void handleCorrectGeniffyMemory()}
                    >
                      <span>Correct Memory</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="nx-btn-light"
                disabled={memoryBusy}
                onClick={() => void handleResetProfileMemory()}
              >
                <span>{memoryBusy ? "Working…" : "Reset Profile Memory"}</span>
              </button>
              {!memoryConfirm ? (
                <button
                  type="button"
                  className="nx-btn-dark"
                  disabled={memoryBusy}
                  onClick={() => setMemoryConfirm(true)}
                >
                  <span>Forget Me (Erase All My Data)</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="nx-btn-dark"
                    disabled={memoryBusy}
                    onClick={() => void handleForgetMe()}
                  >
                    <span>{memoryBusy ? "Erasing…" : "Confirm Permanent Erasure"}</span>
                  </button>
                  <button
                    type="button"
                    className="nx-btn-light"
                    disabled={memoryBusy}
                    onClick={() => setMemoryConfirm(false)}
                  >
                    <span>Cancel</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="nx-bento nx-bento--tile nx-col-12">
            <span className="nx-tag nx-tag--light">SYSTEM</span>
            <p className="nx-card-p">NOXIS Core: <code>{API_BASE_URL}</code></p>
            <p className="nx-card-p">Convex: <code>{CONVEX_URL || "not configured"}</code></p>
            <p className="nx-card-p">Authentication: Convex Auth. Sign in with your username or email and password. Email addresses are not yet verified by link.</p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
