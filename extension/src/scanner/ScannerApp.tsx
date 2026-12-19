import React, { useEffect, useState } from "react";
import {
  BentoCard,
  DotMatrixHeading,
  GrainBackground,
  Logo,
  SectionLabel,
  SplitActionButton,
} from "@fraudx/ui";
import { openExtensionPage, sendBgMessage } from "../shared/client";
import { ExtensionState, ReputationEntry } from "../shared/types";

export function ScannerApp() {
  const [urlInput, setUrlInput] = useState("");
  const [validationError, setValidationError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ReputationEntry | null>(null);
  const [blockedDomains, setBlockedDomains] = useState<string[]>([]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = params.get("url") ?? "";
    if (initial) setUrlInput(initial);
    void sendBgMessage<ExtensionState>("GET_STATE").then((s) =>
      setBlockedDomains(s.blocklist)
    );
  }, []);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError("");
    const trimmed = urlInput.trim();
    let normalized = trimmed;
    try {
      const parsed = new URL(
        trimmed.includes("://") ? trimmed : `https://${trimmed}`
      );
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Unsupported protocol");
      }
      normalized = parsed.toString();
    } catch {
      setValidationError("Enter a valid http:// or https:// destination URL.");
      return;
    }

    setLoading(true);
    try {
      const entry = await sendBgMessage<ReputationEntry>("SCAN_URL", {
        url: normalized,
      });
      setResult(entry);
    } finally {
      setLoading(false);
    }
  };

  const handleBlockResult = async () => {
    if (!result?.domain) return;
    const next = await sendBgMessage<ExtensionState>("BLOCK_DOMAIN", {
      domain: result.domain,
    });
    setBlockedDomains(next.blocklist);
  };

  const isResultBlocked = Boolean(
    result?.domain && blockedDomains.includes(result.domain)
  );

  return (
    <div className="fx-page" style={{ position: "relative" }}>
      <GrainBackground showHalo={false} showParticles={false} />
      <header className="fx-header">
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="fx-icon-btn"
            onClick={() => openExtensionPage("history.html")}
          >
            History
          </button>
          <button
            type="button"
            className="fx-icon-btn"
            onClick={() => openExtensionPage("settings.html")}
          >
            Settings
          </button>
        </div>
      </header>

      <main className="fx-container" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <SectionLabel index="02" title="URL INTELLIGENCE" tone="dark" />
          <DotMatrixHeading as="h1" text="Analyze a destination." dotSize={3.6} />
        </div>

        <form
          onSubmit={handleScan}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            padding: 18,
            borderRadius: 10,
            border: "1px solid var(--border-dark)",
            background: "var(--surface-dark)",
          }}
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://suspicious-domain.example/verify"
            aria-label="Destination URL"
            className="fx-input"
          />
          {validationError && (
            <p style={{ fontSize: 11.5, color: "var(--orange)" }}>
              {validationError}
            </p>
          )}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <SplitActionButton
              type="submit"
              label={loading ? "Scanning..." : "Analyze URL"}
              variant="dark"
              iconTone="orange"
              disabled={loading}
            />
            {loading && <DotMatrixHeading text="Investigating." dotSize={2.2} />}
          </div>
        </form>

        {result && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 12,
            }}
          >
            <BentoCard surface="white">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <SectionLabel index="01" title="VERDICT" tone="light" />
                <span
                  className={`fx-badge ${
                    result.verdict === "malicious" || result.verdict === "blocked"
                      ? "fx-badge--danger"
                      : result.verdict === "suspicious"
                        ? "fx-badge--dark"
                        : "fx-badge--muted"
                  }`}
                >
                  {result.verdict}
                </span>
              </div>
              <p style={{ marginTop: 10, fontSize: 14, fontWeight: 700, wordBreak: "break-all" }}>
                {result.domain}
              </p>
              <p className="fx-card-sub">{result.reason}</p>
            </BentoCard>

            <BentoCard surface="soft">
              <SectionLabel index="02" title="EVIDENCE SOURCES" tone="light" />
              <p style={{ marginTop: 10, fontSize: 12, fontWeight: 600 }}>
                {result.source}
              </p>
              <ul style={{ margin: "8px 0 0", paddingLeft: 16, fontSize: 11.5, lineHeight: 1.55 }}>
                {(result.evidence ?? ["No additional evidence recorded"]).map((ev, i) => (
                  <li key={i}>{ev}</li>
                ))}
              </ul>
            </BentoCard>

            <BentoCard surface="black">
              <SectionLabel index="03" title="ACTIONS" tone="dark" />
              <p style={{ marginTop: 10, fontSize: 12, color: "#d4d4d4" }}>
                {isResultBlocked
                  ? "Domain is enforced in DNR blocklist."
                  : "Enforce DNR block or escalate to full investigation."}
              </p>
              <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="fx-btn-sec"
                  onClick={handleBlockResult}
                  disabled={isResultBlocked}
                >
                  {isResultBlocked ? "Blocked in DNR" : "Block Domain"}
                </button>
              </div>
            </BentoCard>
          </div>
        )}
      </main>
    </div>
  );
}
