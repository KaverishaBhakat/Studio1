import React, { useMemo } from "react";
import {
  DitherCanvas,
  DotMatrixHeading,
  GrainBackground,
  Logo,
  SectionLabel,
  SplitActionButton,
} from "@fraudx/ui";
import { openExtensionPage } from "../shared/client";
import { Verdict } from "../shared/types";

export function WarningApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const targetUrl = params.get("url") ?? "";
  const domain = params.get("domain") ?? "unknown.destination";
  const verdict = (params.get("verdict") ?? "blocked") as Verdict;
  const source = params.get("source") ?? "DNR Enforcement";
  const reason =
    params.get("reason") ??
    "A verified threat or active blocking rule prevented this navigation.";

  const headline = (() => {
    switch (verdict) {
      case "suspicious":
        return "Suspicious Link.";
      case "unknown":
        return "Unknown Verdict.";
      case "malicious":
      case "blocked":
      default:
        return "Access Blocked.";
    }
  })();

  const isHardBlock = verdict === "blocked" || verdict === "malicious";

  const handleReturnToSafety = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.close();
    }
  };

  return (
    <div className="fx-page" style={{ position: "relative", overflow: "hidden" }}>
      <GrainBackground />

      <header className="fx-header" style={{ position: "relative", zIndex: 2 }}>
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <span style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--muted)" }}>
          NOXIS / SECURITY INTERCEPT
        </span>
      </header>

      <main
        className="fx-container"
        style={{
          position: "relative",
          zIndex: 2,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 24,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <SectionLabel index="INTERCEPT" title={verdict.toUpperCase()} tone="dark" />
          <DotMatrixHeading as="h1" text={headline} dotSize={4.8} />
          <p style={{ maxWidth: 560, fontSize: 13.5, lineHeight: 1.6, color: "#c8c8c8" }}>
            {verdict === "suspicious"
              ? "This destination triggered heuristic suspicion signals. It has not been confirmed as malicious, but caution is advised."
              : reason}
          </p>
        </div>

        {/* Compact Evidence Bento Panel */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <div
            className="fx-bento-card"
            style={{ background: "var(--surface-dark)", borderColor: "var(--border-dark)" }}
          >
            <SectionLabel index="01" title="DESTINATION" tone="dark" />
            {/* Never render suspicious destination as a clickable link */}
            <p
              style={{
                marginTop: 8,
                fontSize: 13,
                fontWeight: 600,
                color: "#ffffff",
                wordBreak: "break-all",
              }}
            >
              {domain}
            </p>
            {targetUrl && (
              <p
                style={{
                  marginTop: 4,
                  fontSize: 10.5,
                  color: "var(--muted)",
                  wordBreak: "break-all",
                }}
              >
                {targetUrl}
              </p>
            )}
          </div>

          <div
            className="fx-bento-card"
            style={{ background: "var(--card-soft)", color: "var(--ink)" }}
          >
            <SectionLabel index="02" title="THREAT EVIDENCE" tone="light" />
            <p style={{ marginTop: 8, fontSize: 12.5, fontWeight: 600 }}>
              Source: {source}
            </p>
            <p className="fx-card-sub">{reason}</p>
          </div>

          <div
            className="fx-bento-card"
            style={{ background: "#000", borderColor: "var(--border-dark)", padding: 0 }}
          >
            <div style={{ padding: 12 }}>
              <SectionLabel index="03" title="SIGNAL FIELD" tone="dark" />
            </div>
            <div style={{ height: 68, width: "100%" }}>
              <DitherCanvas mode="blobs" columns={40} />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <SplitActionButton
            label="Return to Safety"
            variant="dark"
            iconTone="orange"
            onClick={handleReturnToSafety}
          />
          <button
            type="button"
            className="fx-btn-sec"
            onClick={() =>
              openExtensionPage(
                `scanner.html?url=${encodeURIComponent(targetUrl || `https://${domain}`)}`
              )
            }
          >
            Investigate with NOXIS
          </button>
          <button
            type="button"
            className="fx-btn-sec"
            onClick={() => openExtensionPage("settings.html#blocklist")}
          >
            Manage Blocklist
          </button>
          {!isHardBlock && targetUrl && (
            <button
              type="button"
              className="fx-btn-sec"
              style={{ color: "var(--muted)" }}
              onClick={() => window.location.assign(targetUrl)}
            >
              Proceed Anyway
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
