"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { API_BASE_URL } from "@/lib/api";
import { clearSession, getSession, setSession } from "@/lib/session";

export default function SettingsPage() {
  const router = useRouter();
  const [username, setUsername] = useState("analyst");
  const [language, setLanguage] = useState<"en" | "hi" | "bn">("en");
  const [redaction, setRedaction] = useState(true);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (s) {
      setUsername(s.username);
      setLanguage(s.language);
      setRedaction(s.privacyRedaction);
    }
  }, []);

  const handleSave = () => {
    setSession({
      username,
      language,
      privacyRedaction: redaction,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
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
            <p style={{ fontSize: 12.5 }}>Signed in as: <strong>{username}</strong></p>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "bn")}
              style={{ height: 38, padding: "0 10px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            >
              <option value="en">English (en)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="bn">Bengali (bn)</option>
            </select>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
              <span>NOXIS Veil automatic redaction</span>
              <input type="checkbox" checked={redaction} onChange={(e) => setRedaction(e.target.checked)} />
            </label>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" className="nx-btn-dark" onClick={handleSave}>
                <span>{saved ? "Saved" : "Save Preferences"}</span>
              </button>
              <button
                type="button"
                className="nx-btn-light"
                onClick={() => {
                  clearSession();
                  router.push("/login");
                }}
              >
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--light">SYSTEM</span>
            <p className="nx-card-p">Backend URL: <code>{API_BASE_URL}</code></p>
            <p className="nx-card-p">Authentication: Convex Auth (username + password)</p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
