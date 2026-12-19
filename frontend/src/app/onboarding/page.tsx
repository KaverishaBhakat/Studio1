"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { getSession, setSession } from "@/lib/session";

export default function OnboardingPage() {
  const router = useRouter();
  const [language, setLanguage] = useState<"en" | "hi" | "bn">("en");
  const [redaction, setRedaction] = useState(true);
  const [autoShield, setAutoShield] = useState(true);

  const handleContinue = () => {
    const existing = getSession();
    setSession({
      username: existing?.username ?? "analyst",
      token: existing?.token,
      language,
      privacyRedaction: redaction,
    });
    router.push("/dashboard");
  };

  return (
    <AppShell title="Onboarding">
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">00 / INITIAL PREFERENCES</p>
          <h1 className="nx-h2" style={{ marginBottom: 6 }}>Configure your workspace.</h1>
          <p className="nx-card-p">
            Set preferred guidance language, privacy redaction defaults, and NOXIS Shield options.
          </p>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">01 / LANGUAGE</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "bn")}
              style={{ height: 38, padding: "0 10px", borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
            >
              <option value="en">English (en)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="bn">Bengali (bn)</option>
            </select>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">02 / PRIVACY VEIL</span>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
              <span>Redact OTPs & keys before AI</span>
              <input type="checkbox" checked={redaction} onChange={(e) => setRedaction(e.target.checked)} />
            </label>
          </div>

          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">03 / NOXIS SHIELD</span>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
              <span>Enable smart link inspection</span>
              <input type="checkbox" checked={autoShield} onChange={(e) => setAutoShield(e.target.checked)} />
            </label>
          </div>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          <button type="button" className="nx-btn-dark" onClick={handleContinue}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Save & Open Dashboard</span>
          </button>
          <button type="button" className="nx-btn-light" onClick={() => router.push("/dashboard")}>
            <span>Skip Optional Setup</span>
          </button>
        </div>
      </div>
    </AppShell>
  );
}
