import React, { useEffect, useState } from "react";
import {
  BentoCard,
  DitherCanvas,
  DotMatrixHeading,
  GrainBackground,
  Logo,
  ProtectionStatusKind,
  SectionLabel,
  SegmentedNavigation,
  SplitActionButton,
  StatusIndicator,
} from "@fraudx/ui";
import {
  formatTime,
  getActiveTabInfo,
  openExtensionPage,
  sendBgMessage,
} from "../shared/client";
import {
  ExtensionState,
  ProtectionMode,
  ReputationEntry,
} from "../shared/types";

const MODE_OPTIONS: { value: ProtectionMode; label: string }[] = [
  { value: "smart", label: "Smart" },
  { value: "automatic", label: "Automatic" },
  { value: "manual", label: "Manual" },
];

export function PopupApp() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [activeUrl, setActiveUrl] = useState("");
  const [activeDomain, setActiveDomain] = useState("—");
  const [siteEntry, setSiteEntry] = useState<ReputationEntry | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [bgState, tab] = await Promise.all([
        sendBgMessage<ExtensionState>("GET_STATE"),
        getActiveTabInfo(),
      ]);
      if (!mounted) return;
      setState(bgState);
      setActiveUrl(tab.url);
      setActiveDomain(tab.domain || "newtab");
      if (tab.url && tab.url.startsWith("http")) {
        const cached = bgState.reputationCache[tab.domain];
        if (cached) setSiteEntry(cached);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleModeChange = async (mode: ProtectionMode) => {
    const next = await sendBgMessage<ExtensionState>("SET_MODE", { mode });
    setState(next);
  };

  const handleScanCurrent = async () => {
    if (!activeUrl || !activeUrl.startsWith("http")) {
      openExtensionPage("scanner.html");
      return;
    }
    setScanning(true);
    try {
      const entry = await sendBgMessage<ReputationEntry>("SCAN_URL", {
        url: activeUrl,
      });
      setSiteEntry(entry);
      const next = await sendBgMessage<ExtensionState>("GET_STATE");
      setState(next);
    } finally {
      setScanning(false);
    }
  };

  const handleToggleBlockCurrent = async () => {
    if (!activeDomain || activeDomain === "newtab" || activeDomain === "extension.internal") {
      openExtensionPage("settings.html#blocklist");
      return;
    }
    const isBlocked = state?.blocklist.includes(activeDomain);
    const next = await sendBgMessage<ExtensionState>(
      isBlocked ? "UNBLOCK_DOMAIN" : "BLOCK_DOMAIN",
      { domain: activeDomain }
    );
    setState(next);
  };

  const statusInfo = (() => {
    if (!state) {
      return {
        kind: "investigating" as ProtectionStatusKind,
        label: "SYNCING",
        headline: "Investigating.",
      };
    }
    if (!state.settings.protectionEnabled) {
      return {
        kind: "disabled" as ProtectionStatusKind,
        label: "PAUSED",
        headline: "Protection Disabled.",
      };
    }
    if (scanning) {
      return {
        kind: "investigating" as ProtectionStatusKind,
        label: "ACTIVE SCAN",
        headline: "Investigating.",
      };
    }
    if (
      state.blocklist.includes(activeDomain) ||
      siteEntry?.verdict === "blocked" ||
      siteEntry?.verdict === "malicious"
    ) {
      return {
        kind: "blocked" as ProtectionStatusKind,
        label: "INTERCEPTED",
        headline: "Access Blocked.",
      };
    }
    if (siteEntry?.verdict === "suspicious") {
      return {
        kind: "risk" as ProtectionStatusKind,
        label: "ELEVATED RISK",
        headline: "Risk Detected.",
      };
    }
    if (!state.backendOnline && !state.settings.offlineFallback) {
      return {
        kind: "offline" as ProtectionStatusKind,
        label: "OFFLINE",
        headline: "System Offline.",
      };
    }
    return {
      kind: "protected" as ProtectionStatusKind,
      label: state.backendOnline ? "CONNECTED" : "LOCAL GUARD",
      headline: "Protected.",
    };
  })();

  const isCurrentBlocked = Boolean(
    state?.blocklist.includes(activeDomain)
  );

  return (
    <div className="fx-popup">
      {/* 1 & 2. Minimal FRAUDX logo header + Settings control */}
      <header className="fx-header">
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <button
          type="button"
          className="fx-icon-btn"
          onClick={() => openExtensionPage("settings.html")}
        >
          Settings
        </button>
      </header>

      {/* 3. Cinematic protection-status hero */}
      <section className="fx-hero">
        <GrainBackground />
        <div className="fx-hero__top">
          <SectionLabel index="SYSTEM" title="01" tone="dark" />
          <StatusIndicator status={statusInfo.kind} label={statusInfo.label} />
        </div>
        <DotMatrixHeading
          as="h1"
          text={statusInfo.headline}
          dotSize={2.8}
          className="fx-hero__title"
        />
        <p className="fx-hero__meta">AI-NATIVE BROWSER SECURITY</p>
      </section>

      {/* 4. Segmented protection-mode navigation */}
      <div className="fx-nav-wrap">
        <SegmentedNavigation
          options={MODE_OPTIONS}
          value={state?.settings.mode ?? "smart"}
          onChange={handleModeChange}
          ariaLabel="Protection mode"
        />
      </div>

      {/* Light bento-grid surface */}
      <main className="fx-light-zone">
        {/* 5. Current website intelligence card */}
        <BentoCard surface="white">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <SectionLabel index="00" title="ACTIVE DESTINATION" tone="light" />
            <span
              className={`fx-badge ${
                isCurrentBlocked || siteEntry?.verdict === "malicious"
                  ? "fx-badge--danger"
                  : siteEntry?.verdict === "suspicious"
                    ? "fx-badge--dark"
                    : "fx-badge--muted"
              }`}
            >
              {isCurrentBlocked ? "blocked" : siteEntry?.verdict ?? "ready"}
            </span>
          </div>
          <p
            style={{
              fontSize: 13,
              fontWeight: 600,
              marginTop: 6,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {activeDomain}
          </p>
          <p className="fx-card-sub">
            {siteEntry?.reason ??
              "DNR rules and local heuristics active. Run a scan for full evidence."}
          </p>
        </BentoCard>

        {/* 6. Bento-grid quick actions */}
        <div className="fx-bento-grid">
          <BentoCard surface="soft" onClick={handleScanCurrent}>
            <SectionLabel index="01" title="INTELLIGENCE" tone="light" />
            <div className="fx-card-title">
              {scanning ? "Scanning..." : "Scan URL"}
            </div>
            <p className="fx-card-sub">Inspect active target</p>
          </BentoCard>

          <BentoCard surface="black" onClick={handleToggleBlockCurrent}>
            <SectionLabel index="02" title="CONTROL" tone="dark" />
            <div className="fx-card-title" style={{ color: "#fff" }}>
              {isCurrentBlocked ? "Unblock Site" : "Block Website"}
            </div>
            <p className="fx-card-sub" style={{ color: "#a09fa3" }}>
              DNR rule enforcement
            </p>
            <div style={{ marginTop: 8, height: 22, width: "100%", overflow: "hidden", borderRadius: 4 }}>
              <DitherCanvas mode="dissolve" columns={28} />
            </div>
          </BentoCard>

          <BentoCard
            surface="white"
            onClick={() => openExtensionPage("history.html")}
          >
            <SectionLabel index="03" title="ACTIVITY" tone="light" />
            <div className="fx-card-title">Protection History</div>
            <p className="fx-card-sub">
              {state?.history.length ?? 0} recorded events
            </p>
          </BentoCard>

          <BentoCard
            surface="tile"
            onClick={() => openExtensionPage("scanner.html")}
          >
            <SectionLabel index="04" title="INVESTIGATION" tone="light" />
            <div className="fx-card-title">URL Terminal</div>
            <p className="fx-card-sub">Deep evidence check</p>
          </BentoCard>
        </div>

        {/* 7. Compact protection history preview */}
        <BentoCard surface="white">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <SectionLabel index="LOG" title="RECENT INTERCEPTS" tone="light" />
            <button
              type="button"
              onClick={() => openExtensionPage("history.html")}
              style={{
                border: 0,
                background: "transparent",
                fontSize: 10,
                fontWeight: 600,
                cursor: "pointer",
                color: "#111",
              }}
            >
              VIEW ALL →
            </button>
          </div>
          {!state?.history.length ? (
            <p className="fx-card-sub">No intercepted events recorded yet.</p>
          ) : (
            state.history.slice(0, 2).map((item, idx) => (
              <div key={item.id} className="fx-history-row">
                <span style={{ fontWeight: 600, color: "#666" }}>
                  {String(idx + 1).padStart(2, "0")} / {item.type}
                </span>
                <span
                  style={{
                    flex: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontWeight: 500,
                  }}
                >
                  {item.domain}
                </span>
                <span style={{ color: "#666", fontSize: 10 }}>
                  {formatTime(item.timestamp)}
                </span>
              </div>
            ))
          )}
        </BentoCard>

        {/* 8. Dashboard CTA */}
        <div style={{ paddingTop: 2 }}>
          <SplitActionButton
            label="Open NOXIS"
            variant="dark"
            iconTone="orange"
            onClick={() => {
              const url = state?.settings.dashboardUrl || "http://localhost:3000";
              window.open(url, "_blank", "noopener,noreferrer");
            }}
            className="w-full"
          />
        </div>
      </main>

      {/* 9. Minimal system footer */}
      <footer className="fx-footer">
        <span>MODE: {(state?.settings.mode ?? "smart").toUpperCase()}</span>
        <span>
          {state?.account.connected ? "ACCOUNT LINKED" : "OFFLINE GUARD"}
        </span>
      </footer>
    </div>
  );
}
