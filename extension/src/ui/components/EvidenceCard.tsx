import React from "react";

type EvidenceCardProps = {
  index?: string;
  category: string;
  severity: string;
  verification?: string;
  source?: string;
  excerpt: string;
  explanation?: string;
};

export function EvidenceCard({
  index,
  category,
  severity,
  verification = "heuristic",
  source,
  excerpt,
  explanation,
}: EvidenceCardProps) {
  const isCritical = severity.toLowerCase() === "high" || severity.toLowerCase() === "critical";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: 14,
        borderRadius: 10,
        background: "#fbfbfb",
        color: "#111111",
        border: "1px solid rgba(17, 17, 17, 0.12)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", color: "#666666", textTransform: "uppercase" }}>
          {index ? `${index} / ` : ""}
          {category}
        </span>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span
            style={{
              padding: "2px 6px",
              borderRadius: 4,
              fontSize: 9.5,
              fontWeight: 600,
              textTransform: "uppercase",
              background: "#e9e9e9",
              color: "#2b2b2b",
            }}
          >
            {verification}
          </span>
          <span
            style={{
              padding: "2px 6px",
              borderRadius: 4,
              fontSize: 9.5,
              fontWeight: 700,
              textTransform: "uppercase",
              background: isCritical ? "var(--orange)" : "#111111",
              color: "#ffffff",
            }}
          >
            {severity}
          </span>
        </div>
      </div>
      <p style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.45, wordBreak: "break-word" }}>
        {excerpt}
      </p>
      {explanation && (
        <p style={{ fontSize: 11.5, color: "#4a4a4a", lineHeight: 1.5 }}>{explanation}</p>
      )}
      {source && (
        <p style={{ fontSize: 10, color: "#666666", letterSpacing: "0.06em" }}>
          SOURCE: {source}
        </p>
      )}
    </div>
  );
}
