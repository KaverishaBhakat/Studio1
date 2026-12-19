import React from "react";

export type RiskBand = "low" | "moderate" | "elevated" | "high" | "critical" | "unknown";

type RiskIndicatorProps = {
  score: number | null;
  band: string;
  disclaimer?: string;
};

export function RiskIndicator({
  score,
  band,
  disclaimer = "Deterministic risk indicator — not a calibrated fraud probability.",
}: RiskIndicatorProps) {
  const normalized = band.toLowerCase();
  const isHigh = normalized === "high" || normalized === "critical";
  const isElevated = normalized === "elevated" || normalized === "moderate";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: 14,
        borderRadius: 10,
        background: "#000000",
        color: "#ffffff",
        border: "1px solid var(--border-dark)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.14em", color: "var(--muted)" }}>
          RISK INDICATOR
        </span>
        <span
          style={{
            padding: "2px 8px",
            borderRadius: 4,
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            background: isHigh ? "var(--orange)" : isElevated ? "#ffffff" : "#222222",
            color: isHigh ? "#ffffff" : isElevated ? "#000000" : "#d4d4d4",
          }}
        >
          {band}
        </span>
      </div>
      <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1 }}>
        {score !== null ? `${score}/100` : "N/A"}
      </div>
      <p style={{ fontSize: 10.5, color: "var(--muted)", lineHeight: 1.45 }}>{disclaimer}</p>
    </div>
  );
}
