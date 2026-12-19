import React from "react";

export type ProtectionStatusKind =
  | "protected"
  | "risk"
  | "blocked"
  | "investigating"
  | "disabled"
  | "offline";

type StatusIndicatorProps = {
  status: ProtectionStatusKind;
  label: string;
};

const DOT_COLOR: Record<ProtectionStatusKind, string> = {
  protected: "#ffffff",
  risk: "#f04100",
  blocked: "#f04100",
  investigating: "#e7e6e9",
  disabled: "#666666",
  offline: "#8f8f8f",
};

export function StatusIndicator({ status, label }: StatusIndicatorProps) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        fontSize: "10px",
        fontWeight: 600,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        color: status === "disabled" ? "#8f8f8f" : "#d4d4d4",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: "6px",
          height: "6px",
          borderRadius: "9999px",
          background: DOT_COLOR[status],
          boxShadow:
            status === "risk" || status === "blocked"
              ? "0 0 8px rgba(240, 65, 0, 0.85)"
              : status === "protected"
                ? "0 0 8px rgba(255, 255, 255, 0.7)"
                : "none",
        }}
      />
      <span>{label}</span>
    </span>
  );
}
