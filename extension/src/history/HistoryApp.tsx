import React, { useEffect, useState } from "react";
import {
  BentoCard,
  DotMatrixHeading,
  Logo,
  SectionLabel,
} from "@fraudx/ui";
import { formatTime, openExtensionPage, sendBgMessage } from "../shared/client";
import { ExtensionState, VERDICT_LABEL } from "../shared/types";

export function HistoryApp() {
  const [state, setState] = useState<ExtensionState | null>(null);

  useEffect(() => {
    void sendBgMessage<ExtensionState>("GET_STATE").then(setState);
  }, []);

  const handleClear = async () => {
    const next = await sendBgMessage<ExtensionState>("CLEAR_HISTORY");
    setState(next);
  };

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
            onClick={() => openExtensionPage("settings.html")}
          >
            Settings
          </button>
        </div>
      </header>

      <main className="fx-container" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <SectionLabel index="03" title="PROTECTION HISTORY" tone="light" />
            <DotMatrixHeading as="h1" text="Activity Log." dotSize={3.6} />
          </div>
          <button
            type="button"
            className="fx-btn-sec fx-btn-sec--light"
            onClick={handleClear}
            disabled={!state?.history.length}
          >
            Clear Log
          </button>
        </div>

        <BentoCard surface="white">
          {!state?.history.length ? (
            <p className="fx-card-sub">
              No protection events recorded yet. Intercepts and URL scans appear here.
            </p>
          ) : (
            state.history.map((item, idx) => (
              <div
                key={item.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "130px 1fr auto auto",
                  gap: 12,
                  alignItems: "center",
                  padding: "12px 0",
                  borderBottom:
                    idx < state.history.length - 1
                      ? "1px solid rgba(17,17,17,0.1)"
                      : "none",
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em" }}>
                  {String(idx + 1).padStart(2, "0")} / {item.type}
                </span>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600 }}>{item.domain}</p>
                  <p style={{ fontSize: 11, color: "#666666", marginTop: 2 }}>
                    {item.source} — {item.reason}
                  </p>
                </div>
                <span
                  className={`fx-badge ${
                    item.verdict === "blocked" || item.verdict === "malicious"
                      ? "fx-badge--danger"
                      : item.verdict === "suspicious"
                        ? "fx-badge--dark"
                        : "fx-badge--muted"
                  }`}
                >
                  {VERDICT_LABEL[item.verdict] ?? item.verdict}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 11, color: "#666666" }}>
                    {formatTime(item.timestamp)}
                  </span>
                  <button
                    type="button"
                    className="fx-btn-sec fx-btn-sec--light"
                    style={{ height: 28, padding: "0 10px", fontSize: 10.5 }}
                    onClick={() =>
                      openExtensionPage(
                        `scanner.html?url=${encodeURIComponent(item.url)}`
                      )
                    }
                  >
                    Details
                  </button>
                </div>
              </div>
            ))
          )}
        </BentoCard>
      </main>
    </div>
  );
}
