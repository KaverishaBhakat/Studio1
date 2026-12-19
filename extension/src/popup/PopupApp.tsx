import React, { useCallback, useEffect, useState } from "react";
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
} from "@noxis/ui";
import { formatAgo, formatTime, getActiveTabInfo, openExtensionPage, openUrl, sendBgMessage } from "../shared/client";
import { ExtensionState, ProtectionMode, ReputationEntry, VERDICT_LABEL } from "../shared/types";

const MODE_OPTIONS: { value: ProtectionMode; label: string }[] = [
  { value: "smart", label: "Smart" },
  { value: "automatic", label: "Automatic" },
  { value: "manual", label: "Manual" },
];

const MODE_HELP: Record<ProtectionMode, string> = {
  automatic: "Blocks reviewed threat-feed domains + your blocklist; checks clicked links.",
  smart: "Checks clicked external links and warns on evidence; blocks your blocklist.",
  manual: "Only your blocklist and the scans you run. No automatic checks.",
};

export function PopupApp() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [activeUrl, setActiveUrl] = useState("");
  const [activeDomain, setActiveDomain] = useState("");
  const [siteEntry, setSiteEntry] = useState<ReputationEntry | null>(null);
  const [scanning, setScanning] = useState(false);
  const [investigating, setInvestigating] = useState(false);
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => setState(await sendBgMessage<ExtensionState>("GET_STATE")), []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [bgState, tab] = await Promise.all([sendBgMessage<ExtensionState>("GET_STATE"), getActiveTabInfo()]);
        if (!mounted) return;
        setState(bgState);
        setActiveUrl(tab.url);
        setActiveDomain(tab.domain);
        if (tab.domain) {
          const key = Object.keys(bgState.reputationCache).find((k) => k.includes(`//${tab.domain}`) || k === tab.domain);
          if (key) setSiteEntry(bgState.reputationCache[key]);
        }
        // Live backend status every time the popup opens.
        const checked = await sendBgMessage<ExtensionState>("CHECK_BACKEND");
        if (mounted) setState(checked);
      } catch (e) {
        if (mounted) setMessage(e instanceof Error ? e.message : String(e));
      }
    })();
    const onChange = () => void refresh().catch(() => undefined);
    chrome.storage?.onChanged?.addListener(onChange);
    return () => {
      mounted = false;
      chrome.storage?.onChanged?.removeListener(onChange);
    };
  }, [refresh]);

  const run = async (fn: () => Promise<void>) => {
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const handleModeChange = (mode: ProtectionMode) => run(async () => setState(await sendBgMessage<ExtensionState>("SET_MODE", { mode })));

  const handleScanCurrent = () =>
    run(async () => {
      if (!activeDomain) {
        openExtensionPage("scanner.html");
        return;
      }
      setScanning(true);
      try {
        setSiteEntry(await sendBgMessage<ReputationEntry>("SCAN_URL", { url: activeUrl, fresh: true }));
        await refresh();
      } finally {
        setScanning(false);
      }
    });

  const handleInvestigate = () =>
    run(async () => {
      if (!activeDomain) return;
      setInvestigating(true);
      try {
        await sendBgMessage("CREATE_INVESTIGATION", { inputType: "url", text: activeUrl });
      } finally {
        setInvestigating(false);
      }
    });

  const handleToggleBlockCurrent = () =>
    run(async () => {
      if (!activeDomain) {
        openExtensionPage("settings.html#blocklist");
        return;
      }
      const isBlocked = state?.blocklist.includes(activeDomain);
      if (!isBlocked && !window.confirm(`Block ${activeDomain} and all its subdomains in this browser?`)) return;
      setState(await sendBgMessage<ExtensionState>(isBlocked ? "UNBLOCK_DOMAIN" : "BLOCK_DOMAIN", { domain: activeDomain }));
    });

  const connect = () =>
    run(async () => {
      setPairing(true);
      await sendBgMessage("START_PAIRING");
    });

  const submitCode = () =>
    run(async () => {
      setState(await sendBgMessage<ExtensionState>("EXCHANGE_PAIRING_CODE", { code }));
      setCode("");
      setPairing(false);
    });

  const disconnect = () =>
    run(async () => {
      setState(await sendBgMessage<ExtensionState>("DISCONNECT_ACCOUNT"));
    });

  const isCurrentBlocked = Boolean(activeDomain && state?.blocklist.some((d) => activeDomain === d || activeDomain.endsWith(`.${d}`)));

  const statusInfo = ((): { kind: ProtectionStatusKind; label: string; headline: string } => {
    if (!state) return { kind: "investigating", label: "LOADING", headline: "Starting." };
    if (!state.settings.protectionEnabled) return { kind: "disabled", label: "PAUSED", headline: "Protection Off." };
    if (scanning) return { kind: "investigating", label: "CHECKING", headline: "Investigating." };
    if (isCurrentBlocked || siteEntry?.verdict === "blocked" || siteEntry?.verdict === "malicious")
      return { kind: "blocked", label: "THREAT", headline: "Access Blocked." };
    if (siteEntry?.verdict === "suspicious") return { kind: "risk", label: "ELEVATED RISK", headline: "Risk Detected." };
    if (!state.backendOnline) return { kind: "offline", label: "OFFLINE · LOCAL RULES", headline: "Local Guard." };
    return { kind: "protected", label: state.account.connected ? "CONNECTED" : "NOT CONNECTED", headline: "Shield Active." };
  })();

  const badge = isCurrentBlocked ? "blocked" : siteEntry ? siteEntry.verdict : null;

  return (
    <div className="fx-popup">
      <header className="fx-header">
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <button type="button" className="fx-icon-btn" onClick={() => openExtensionPage("settings.html")}>
          Settings
        </button>
      </header>

      <section className="fx-hero">
        <GrainBackground />
        <div className="fx-hero__top">
          <SectionLabel index="SYSTEM" title="01" tone="dark" />
          <StatusIndicator status={statusInfo.kind} label={statusInfo.label} />
        </div>
        <DotMatrixHeading as="h1" text={statusInfo.headline} dotSize={2.8} className="fx-hero__title" />
        <p className="fx-hero__meta">
          CORE {state?.backendOnline ? "ONLINE" : "OFFLINE"} · {state?.dnr?.personalRules ?? 0} PERSONAL / {state?.dnr?.feedRules ?? 0} FEED RULES
        </p>
      </section>

      <div className="fx-nav-wrap">
        <SegmentedNavigation options={MODE_OPTIONS} value={state?.settings.mode ?? "smart"} onChange={(m) => void handleModeChange(m)} ariaLabel="Protection mode" />
        <p className="fx-card-sub" style={{ color: "#a09fa3", marginTop: 6 }}>{MODE_HELP[state?.settings.mode ?? "smart"]}</p>
      </div>

      <main className="fx-light-zone">
        {message && (
          <BentoCard surface="black">
            <p className="fx-card-sub" style={{ color: "#ff8a5c" }} role="alert">{message}</p>
          </BentoCard>
        )}

        {/* Account */}
        <BentoCard surface={state?.account.connected ? "white" : "soft"}>
          <SectionLabel index="ACC" title="NOXIS ACCOUNT" tone="light" />
          {state?.account.connected ? (
            <>
              <p className="fx-card-sub">
                Connected · session {state.account.sessionId?.slice(0, 8)}… · token renews automatically
              </p>
              <button type="button" className="fx-icon-btn" style={{ marginTop: 6, color: "#111", borderColor: "#ccc" }} onClick={() => void disconnect()}>
                Disconnect
              </button>
            </>
          ) : (
            <>
              <p className="fx-card-sub">{state?.account.lastError ?? "Connect to check reputation, sync the threat feed and open investigations."}</p>
              <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <button type="button" className="fx-icon-btn" style={{ color: "#111", borderColor: "#111" }} onClick={() => void connect()}>
                  Connect Account
                </button>
                {pairing && (
                  <>
                    <input
                      aria-label="Pairing code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="ABCD-EFGH"
                      maxLength={9}
                      style={{ width: 96, height: 26, fontFamily: "inherit", fontSize: 11, padding: "0 6px", border: "1px solid #ccc", borderRadius: 4 }}
                    />
                    <button type="button" className="fx-icon-btn" style={{ color: "#111", borderColor: "#ccc" }} disabled={code.replace("-", "").length !== 8} onClick={() => void submitCode()}>
                      Use code
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </BentoCard>

        <BentoCard surface="white">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <SectionLabel index="00" title="ACTIVE DESTINATION" tone="light" />
            <span className={`fx-badge ${badge === "blocked" || badge === "malicious" ? "fx-badge--danger" : badge === "suspicious" ? "fx-badge--dark" : "fx-badge--muted"}`}>
              {badge ? VERDICT_LABEL[badge] : "not checked"}
            </span>
          </div>
          <p style={{ fontSize: 13, fontWeight: 600, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {activeDomain || "No web page in this tab"}
          </p>
          <p className="fx-card-sub">
            {siteEntry?.reason ?? (activeDomain ? "Not checked yet. Run a scan for evidence." : "Open a website to scan it.")}
          </p>
          {siteEntry?.evidence?.slice(0, 3).map((e, i) => (
            <p key={i} className="fx-card-sub" style={{ fontSize: 10 }}>· {e.source}: {e.detail}{e.synthetic ? " (synthetic)" : ""}</p>
          ))}
          {siteEntry && <p className="fx-card-sub" style={{ fontSize: 10 }}>Source: {siteEntry.source}{siteEntry.providerStatus ? ` · provider ${siteEntry.providerStatus}` : ""} · {formatAgo(siteEntry.checkedAt)}</p>}
        </BentoCard>

        <div className="fx-bento-grid">
          <BentoCard surface="soft" onClick={() => openExtensionPage(activeDomain ? `scanner.html?auto=1&url=${encodeURIComponent(activeUrl)}` : "scanner.html")}>
            <SectionLabel index="01" title="INTELLIGENCE" tone="light" />
            <div className="fx-card-title">Deep Scan Website</div>
            <p className="fx-card-sub">Content, TLS, domain age + AI</p>
          </BentoCard>

          <BentoCard surface="black" onClick={() => void handleToggleBlockCurrent()}>
            <SectionLabel index="02" title="CONTROL" tone="dark" />
            <div className="fx-card-title" style={{ color: "#fff" }}>{isCurrentBlocked ? "Unblock Site" : "Block Website"}</div>
            <p className="fx-card-sub" style={{ color: "#a09fa3" }}>Browser-level DNR rule</p>
            <div style={{ marginTop: 8, height: 22, width: "100%", overflow: "hidden", borderRadius: 4 }}>
              <DitherCanvas mode="dissolve" columns={28} />
            </div>
          </BentoCard>

          <BentoCard surface="white" onClick={() => (state?.account.connected && activeDomain ? void handleInvestigate() : openExtensionPage("scanner.html"))}>
            <SectionLabel index="03" title="INVESTIGATION" tone="light" />
            <div className="fx-card-title">{investigating ? "Opening…" : "Full Investigation"}</div>
            <p className="fx-card-sub">{state?.account.connected ? "Agents + trust report in NOXIS" : "Connect account first"}</p>
          </BentoCard>

          <BentoCard surface="tile" onClick={() => openExtensionPage("history.html")}>
            <SectionLabel index="04" title="ACTIVITY" tone="light" />
            <div className="fx-card-title">History</div>
            <p className="fx-card-sub">{state?.history.length ?? 0} local events</p>
          </BentoCard>
        </div>

        <BentoCard surface="white">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <SectionLabel index="LOG" title="RECENT EVENTS" tone="light" />
            <button type="button" onClick={() => openExtensionPage("history.html")} style={{ border: 0, background: "transparent", fontSize: 10, fontWeight: 600, cursor: "pointer", color: "#111" }}>
              VIEW ALL →
            </button>
          </div>
          {!state?.history.length ? (
            <p className="fx-card-sub">No events recorded yet.</p>
          ) : (
            state.history.slice(0, 2).map((item, idx) => (
              <div key={item.id} className="fx-history-row">
                <span style={{ fontWeight: 600, color: "#666" }}>{String(idx + 1).padStart(2, "0")} / {item.type}</span>
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500 }}>{item.domain}</span>
                <span style={{ color: "#666", fontSize: 10 }}>{formatTime(item.timestamp)}</span>
              </div>
            ))
          )}
        </BentoCard>

        <div style={{ paddingTop: 2 }}>
          <SplitActionButton
            label="Open NOXIS"
            variant="dark"
            iconTone="orange"
            onClick={() => openUrl(`${state?.settings.dashboardUrl ?? "http://localhost:3000"}/dashboard`)}
            className="w-full"
          />
        </div>
      </main>

      <footer className="fx-footer">
        <span>MODE: {(state?.settings.mode ?? "smart").toUpperCase()}</span>
        <span>FEED v{state?.feedState.version ?? 0} · {formatAgo(state?.feedState.syncedAt)}</span>
      </footer>
    </div>
  );
}
