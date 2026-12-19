import React, { useEffect, useState } from "react";
import {
  BentoCard,
  DotMatrixHeading,
  Logo,
  SectionLabel,
  SegmentedNavigation,
  SplitActionButton,
} from "@fraudx/ui";
import { openExtensionPage, sendBgMessage } from "../shared/client";
import { ExtensionSettings, ExtensionState, ProtectionMode } from "../shared/types";

const MODE_OPTIONS: { value: ProtectionMode; label: string }[] = [
  { value: "smart", label: "Smart" },
  { value: "automatic", label: "Automatic" },
  { value: "manual", label: "Manual" },
];

export function SettingsApp() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [newDomain, setNewDomain] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [newAllow, setNewAllow] = useState("");
  const [backendDraft, setBackendDraft] = useState("");
  const [dashboardDraft, setDashboardDraft] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    void sendBgMessage<ExtensionState>("GET_STATE")
      .then((st) => {
        setState(st);
        setBackendDraft(st.settings.backendUrl);
        setDashboardDraft(st.settings.dashboardUrl);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const act = async (type: string, payload?: Record<string, unknown>, after?: () => void) => {
    setError("");
    setInfo("");
    try {
      const next = await sendBgMessage<ExtensionState>(type, payload);
      if (next && typeof next === "object" && "settings" in next) setState(next);
      after?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const updateSettings = (patch: Partial<ExtensionSettings>) => act("UPDATE_SETTINGS", { patch });

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    await act("BLOCK_DOMAIN", { domain: newDomain.trim() }, () => setNewDomain(""));
  };

  const handleUnblock = (domain: string) => act("UNBLOCK_DOMAIN", { domain });

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairCode.trim()) {
      await act("START_PAIRING", undefined, () => setInfo("Approve the connection on the NOXIS website, then return here."));
      return;
    }
    await act("EXCHANGE_PAIRING_CODE", { code: pairCode.trim() }, () => setPairCode(""));
  };

  const handleDisconnect = () => act("DISCONNECT_ACCOUNT");

  const syncNow = async () => {
    setError("");
    try {
      const r = await sendBgMessage<{ ok: boolean; error?: string; count?: number }>("SYNC_FEED");
      setInfo(r.ok ? `Feed synced: ${r.count} indicator(s).` : `Sync failed: ${r.error}. Existing rules kept.`);
      setState(await sendBgMessage<ExtensionState>("GET_STATE"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const s = state?.settings;

  return (
    <div className="fx-page fx-page--light">
      <header className="fx-header">
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="fx-icon-btn"
            onClick={() => openExtensionPage("scanner.html")}
          >
            Scanner
          </button>
          <button
            type="button"
            className="fx-icon-btn"
            onClick={() => openExtensionPage("history.html")}
          >
            History
          </button>
        </div>
      </header>

      <main className="fx-container" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <SectionLabel index="00" title="SYSTEM CONFIGURATION" tone="light" />
          <DotMatrixHeading as="h1" text="Settings." dotSize={3.6} />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 12,
          }}
        >
          {/* 01 / Protection */}
          <BentoCard surface="white">
            <SectionLabel index="01" title="PROTECTION" tone="light" />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
                <span>Real-time Protection</span>
                <input
                  type="checkbox"
                  checked={Boolean(s?.protectionEnabled)}
                  onChange={(e) =>
                    void updateSettings({ protectionEnabled: e.target.checked })
                  }
                />
              </label>
              <SegmentedNavigation
                options={MODE_OPTIONS}
                value={s?.mode ?? "smart"}
                onChange={(mode) => void updateSettings({ mode })}
              />
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span>DNR Automatic Blocking</span>
                <input
                  type="checkbox"
                  checked={Boolean(s?.dnrAutoBlock)}
                  onChange={(e) =>
                    void updateSettings({ dnrAutoBlock: e.target.checked })
                  }
                />
              </label>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span>Smart Link Interception</span>
                <input
                  type="checkbox"
                  checked={Boolean(s?.smartLinkInterception)}
                  onChange={(e) =>
                    void updateSettings({ smartLinkInterception: e.target.checked })
                  }
                />
              </label>
            </div>
          </BentoCard>

          {(error || info) && (
            <BentoCard surface="white">
              <p role="alert" style={{ fontSize: 12, color: error ? "var(--orange)" : "#111" }}>{error || info}</p>
            </BentoCard>
          )}

          {/* 02 / Blocklist */}
          <BentoCard surface="black" className="fx-blocklist-card">
            <SectionLabel index="02" title="BLOCKLIST" tone="dark" />
            <form onSubmit={handleAddBlock} style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <input
                type="text"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder="domain-to-block.test"
                className="fx-input"
                style={{ height: 34 }}
              />
              <button type="submit" className="fx-btn-sec" style={{ height: 34 }}>
                Add
              </button>
            </form>
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
              {!state?.blocklist.length ? (
                <p style={{ fontSize: 11, color: "var(--muted)" }}>
                  No custom blocked domains.
                </p>
              ) : (
                state.blocklist.map((d) => (
                  <div
                    key={d}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 11.5,
                      padding: "6px 8px",
                      borderRadius: 6,
                      background: "var(--surface-dark)",
                    }}
                  >
                    <span>{d}</span>
                    <button
                      type="button"
                      onClick={() => void handleUnblock(d)}
                      style={{
                        border: 0,
                        background: "transparent",
                        color: "var(--orange)",
                        fontSize: 10.5,
                        cursor: "pointer",
                      }}
                    >
                      REMOVE
                    </button>
                  </div>
                ))
              )}
            </div>
          </BentoCard>

          {/* 02b / Allowlist */}
          <BentoCard surface="white">
            <SectionLabel index="02B" title="ALWAYS ALLOW" tone="light" />
            <p className="fx-card-sub" style={{ marginTop: 8 }}>Allowed domains override your blocklist and the threat feed.</p>
            <form onSubmit={(e) => { e.preventDefault(); if (newAllow.trim()) void act("ALLOW_DOMAIN", { domain: newAllow.trim() }, () => setNewAllow("")); }} style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input type="text" value={newAllow} onChange={(e) => setNewAllow(e.target.value)} placeholder="trusted-site.example" className="fx-input fx-input--light" style={{ height: 34 }} />
              <button type="submit" className="fx-btn-sec" style={{ height: 34 }}>Allow</button>
            </form>
            {(state?.allowlist ?? []).map((d) => (
              <div key={d} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, padding: "4px 0" }}>
                <span>{d}</span>
                <button type="button" onClick={() => void act("REMOVE_ALLOW", { domain: d })} style={{ border: 0, background: "transparent", color: "var(--orange)", fontSize: 10.5, cursor: "pointer" }}>REMOVE</button>
              </div>
            ))}
          </BentoCard>

          {/* 03 / Threat Intelligence */}
          <BentoCard surface="soft">
            <SectionLabel index="03" title="THREAT INTELLIGENCE" tone="light" />
            <p className="fx-card-sub" style={{ marginTop: 10 }}>
              Reviewed feed indicators: {state?.feed.length ?? 0} (v{state?.feedState.version ?? 0}{state?.feedState.syncedAt ? `, synced ${new Date(state.feedState.syncedAt).toLocaleString()}` : ", never synced"}){state?.feedState.lastError ? ` · last error: ${state.feedState.lastError}` : ""}
            </p>
            <p className="fx-card-sub">Browser rules: {state?.dnr?.personalRules ?? 0} personal · {state?.dnr?.feedRules ?? 0} feed{state?.dnr?.lastError ? ` · rule error: ${state.dnr.lastError}` : ""}</p>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, marginTop: 12 }}>
              <span>Enforce feed indicators in Automatic mode</span>
              <input type="checkbox" checked={Boolean(s?.dnrAutoBlock)} onChange={(e) => void updateSettings({ dnrAutoBlock: e.target.checked })} />
            </label>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, marginTop: 8 }}>
              <span>Check clicked links (Smart / Automatic)</span>
              <input type="checkbox" checked={Boolean(s?.smartLinkInterception)} onChange={(e) => void updateSettings({ smartLinkInterception: e.target.checked })} />
            </label>
            <button type="button" className="fx-btn-sec" style={{ marginTop: 10 }} disabled={!state?.account.connected} onClick={() => void syncNow()}>
              Sync feed now
            </button>
          </BentoCard>

          {/* 04 / Privacy */}
          <BentoCard surface="white">
            <SectionLabel index="04" title="PRIVACY" tone="light" />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <p className="fx-card-sub">History keeps domain + path only (no query strings). Sensitive values in investigations are redacted by NOXIS Core before storage or AI.</p>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span>Allow Gemini analysis for investigations I start</span>
                <input
                  type="checkbox"
                  checked={Boolean(s?.externalAiConsent)}
                  onChange={(e) =>
                    void updateSettings({ externalAiConsent: e.target.checked })
                  }
                />
              </label>
            </div>
          </BentoCard>

          {/* 05 / Account */}
          <BentoCard surface="black">
            <SectionLabel index="05" title="ACCOUNT" tone="dark" />
            {state?.account.connected ? (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <p style={{ fontSize: 12, color: "#fff" }}>
                  Connected session: {state.account.sessionId?.slice(0, 12)}…
                </p>
                <p style={{ fontSize: 11, color: "#a09fa3" }}>Scopes: {state.account.scopes?.join(", ")}. Tokens live in memory only; reconnect after a browser restart.</p>
                <button type="button" className="fx-btn-sec" onClick={() => void handleDisconnect()}>
                  Disconnect Session
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleConnect(e)} style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                {state?.account.lastError && <p style={{ fontSize: 11, color: "#ff8a5c" }}>{state.account.lastError}</p>}
                <input
                  type="text"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                  placeholder="Pairing code (optional): ABCD-EFGH"
                  maxLength={9}
                  className="fx-input"
                  style={{ height: 34 }}
                />
                <SplitActionButton type="submit" label={pairCode.trim() ? "Use pairing code" : "Connect Account"} variant="dark" iconTone="orange" />
              </form>
            )}
          </BentoCard>

          {/* 06 / System */}
          <BentoCard surface="soft">
            <SectionLabel index="06" title="SYSTEM" tone="light" />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ fontSize: 11, color: "#555" }}>
                Backend URL
                <input type="url" value={backendDraft} onChange={(e) => setBackendDraft(e.target.value)} className="fx-input fx-input--light" style={{ height: 34, marginTop: 4 }} />
              </label>
              <label style={{ fontSize: 11, color: "#555" }}>
                Dashboard URL
                <input type="url" value={dashboardDraft} onChange={(e) => setDashboardDraft(e.target.value)} className="fx-input fx-input--light" style={{ height: 34, marginTop: 4 }} />
              </label>
              <button
                type="button"
                className="fx-btn-sec"
                disabled={backendDraft === s?.backendUrl && dashboardDraft === s?.dashboardUrl}
                onClick={() => void updateSettings({ backendUrl: backendDraft.trim(), dashboardUrl: dashboardDraft.trim() })}
              >
                Save URLs (changing the backend disconnects your account)
              </button>
              <label style={{ fontSize: 11, color: "#555" }}>
                Guidance Language
                <select
                  value={s?.language ?? "en"}
                  onChange={(e) =>
                    void updateSettings({
                      language: e.target.value as ExtensionSettings["language"],
                    })
                  }
                  className="fx-input fx-input--light"
                  style={{ height: 34, marginTop: 4 }}
                >
                  <option value="en">English (en)</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="bn">Bengali (bn)</option>
                </select>
              </label>
            </div>
          </BentoCard>
        </div>
      </main>
    </div>
  );
}
