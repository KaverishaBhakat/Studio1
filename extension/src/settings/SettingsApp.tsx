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
  const [sessionToken, setSessionToken] = useState("");

  useEffect(() => {
    void sendBgMessage<ExtensionState>("GET_STATE").then(setState);
  }, []);

  const updateSettings = async (patch: Partial<ExtensionSettings>) => {
    const next = await sendBgMessage<ExtensionState>("UPDATE_SETTINGS", { patch });
    setState(next);
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    const next = await sendBgMessage<ExtensionState>("BLOCK_DOMAIN", {
      domain: newDomain.trim(),
    });
    setState(next);
    setNewDomain("");
  };

  const handleUnblock = async (domain: string) => {
    const next = await sendBgMessage<ExtensionState>("UNBLOCK_DOMAIN", { domain });
    setState(next);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken.trim()) return;
    const next = await sendBgMessage<ExtensionState>("CONNECT_ACCOUNT", {
      token: sessionToken.trim(),
    });
    setState(next);
    setSessionToken("");
  };

  const handleDisconnect = async () => {
    const next = await sendBgMessage<ExtensionState>("DISCONNECT_ACCOUNT");
    setState(next);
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

          {/* 03 / Threat Intelligence */}
          <BentoCard surface="soft">
            <SectionLabel index="03" title="THREAT INTELLIGENCE" tone="light" />
            <p className="fx-card-sub" style={{ marginTop: 10 }}>
              Local threat-feed indicators: {state?.feedDomains.length ?? 0}
            </p>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, marginTop: 12 }}>
              <span>Offline Heuristic Fallback</span>
              <input
                type="checkbox"
                checked={Boolean(s?.offlineFallback)}
                onChange={(e) =>
                  void updateSettings({ offlineFallback: e.target.checked })
                }
              />
            </label>
          </BentoCard>

          {/* 04 / Privacy */}
          <BentoCard surface="white">
            <SectionLabel index="04" title="PRIVACY" tone="light" />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span>Redact sensitive tokens locally</span>
                <input
                  type="checkbox"
                  checked={Boolean(s?.privacyRedactInputs)}
                  onChange={(e) =>
                    void updateSettings({ privacyRedactInputs: e.target.checked })
                  }
                />
              </label>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span>External AI scan consent</span>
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
                  Connected session: {state.account.sessionId}
                </p>
                <button type="button" className="fx-btn-sec" onClick={handleDisconnect}>
                  Disconnect Session
                </button>
              </div>
            ) : (
              <form onSubmit={handleConnect} style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <input
                  type="password"
                  value={sessionToken}
                  onChange={(e) => setSessionToken(e.target.value)}
                  placeholder="Paste fxe1... extension token"
                  className="fx-input"
                  style={{ height: 34 }}
                />
                <SplitActionButton
                  type="submit"
                  label="Connect Account"
                  variant="dark"
                  iconTone="orange"
                />
              </form>
            )}
          </BentoCard>

          {/* 06 / System */}
          <BentoCard surface="soft">
            <SectionLabel index="06" title="SYSTEM" tone="light" />
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ fontSize: 11, color: "#555" }}>
                Backend URL
                <input
                  type="url"
                  value={s?.backendUrl ?? "http://localhost:8000"}
                  onChange={(e) =>
                    void updateSettings({ backendUrl: e.target.value })
                  }
                  className="fx-input fx-input--light"
                  style={{ height: 34, marginTop: 4 }}
                />
              </label>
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
                  <option value="es">Spanish (es)</option>
                </select>
              </label>
            </div>
          </BentoCard>
        </div>
      </main>
    </div>
  );
}
