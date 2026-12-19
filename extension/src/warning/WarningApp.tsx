import React, { useEffect, useMemo, useState } from "react";
import {
  DitherCanvas,
  DotMatrixHeading,
  GrainBackground,
  Logo,
  SectionLabel,
  SplitActionButton,
} from "@fraudx/ui";
import { openExtensionPage, sendBgMessage } from "../shared/client";
import { ExtensionState, Verdict } from "../shared/types";

function safeHttpUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export function WarningApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const targetUrl = safeHttpUrl(params.get("url") ?? "");
  const domain = (params.get("domain") ?? "").toLowerCase().replace(/[^a-z0-9.-]/g, "") || "unknown destination";
  const via = params.get("source") ?? "";
  // The explanation comes from the extension's own state, never from URL text (this page is web-accessible).
  const [verdict, setVerdict] = useState<Verdict>("unknown");
  const [source, setSource] = useState("NOXIS Shield");
  const [reason, setReason] = useState("Checking why this page was stopped…");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void sendBgMessage<ExtensionState>("GET_STATE")
      .then((st) => {
        const m = (list: string[]) => list.find((d) => domain === d || domain.endsWith(`.${d}`));
        const personal = m(st.blocklist);
        const ind = st.feed.find((i) => domain === i.target || domain.endsWith(`.${i.target}`));
        const cached = Object.values(st.reputationCache).find((e) => e.domain === domain);
        if (personal) {
          setVerdict("blocked");
          setSource("Your blocklist (browser DNR rule)");
          setReason(`You blocked ${personal}. Chrome stopped this navigation before the page loaded.`);
        } else if (ind) {
          setVerdict(ind.verdict === "VERIFIED_MALICIOUS" ? "malicious" : "suspicious");
          setSource(`NOXIS reviewed threat feed${ind.synthetic ? " (synthetic test indicator)" : ""}`);
          setReason(`${ind.target} is a reviewer-approved indicator (${ind.verdict}${ind.source ? `, source: ${ind.source}` : ""}).`);
        } else if (cached && (cached.verdict === "malicious" || cached.verdict === "suspicious")) {
          setVerdict(cached.verdict);
          setSource(cached.source);
          setReason(cached.reason);
        } else {
          setVerdict("unknown");
          setSource("NOXIS Shield");
          setReason("No current rule or evidence explains this redirect. The rule may have been removed.");
        }
      })
      .catch(() => setReason("Could not read NOXIS Shield state."));
  }, [domain]);

  const proceed = async () => {
    const dest = targetUrl || `https://${domain}/`;
    if (!window.confirm(`Allow ${domain} for 10 minutes and continue? Only do this if you are sure the site is legitimate.`)) return;
    try {
      await sendBgMessage("ALLOW_TEMPORARILY", { domain, minutes: 10 });
      window.location.assign(dest);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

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

  void via;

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
            {reason}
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
          {domain !== "unknown destination" && (
            <button type="button" className="fx-btn-sec" style={{ color: "var(--muted)" }} onClick={() => void proceed()}>
              Proceed anyway (10 min)
            </button>
          )}
          {notice && <p style={{ fontSize: 11, color: "var(--orange)" }}>{notice}</p>}
        </div>
      </main>
    </div>
  );
}
