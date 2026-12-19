"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { convexMutation, setPrefs } from "@/lib/auth";

export default function OnboardingPage() {
  const router = useRouter();
  const [language, setLanguage] = useState<"en" | "hi" | "bn">("en");
  const [externalAi, setExternalAi] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleContinue = async () => {
    setBusy(true);
    setError("");
    setPrefs({ language, externalAiDefault: externalAi });
    try {
      await convexMutation("users:updateProfile", { preferredLanguage: language });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? `Could not save to your account: ${err.message}` : "Could not save preferences.");
    } finally {
      setBusy(false);
    }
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
            <p className="nx-card-p">OTPs, passwords, card numbers and keys are always redacted on the server before storage or AI.</p>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
              <span>Allow Gemini analysis by default</span>
              <input type="checkbox" checked={externalAi} onChange={(e) => setExternalAi(e.target.checked)} />
            </label>
          </div>

          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">03 / NOXIS SHIELD</span>
            <p className="nx-card-p">Browser protection settings live in the extension. Connect it from the Protection Center.</p>
          </div>
        </div>

        {error && <p style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
        <div style={{ display: "flex", gap: 12 }}>
          <button type="button" className="nx-btn-dark" disabled={busy} onClick={() => void handleContinue()}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>{busy ? "Saving…" : "Save & Open Dashboard"}</span>
          </button>
          <button type="button" className="nx-btn-light" onClick={() => router.push("/dashboard")}>
            <span>Skip Optional Setup</span>
          </button>
        </div>
      </div>
    </AppShell>
  );
}
