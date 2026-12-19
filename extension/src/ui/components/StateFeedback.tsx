import React from "react";
import { DotMatrixHeading } from "./DotMatrixHeading";
import { SplitActionButton } from "./SplitActionButton";

export function LoadingState({
  label = "SYSTEM / INITIALIZING",
  message = "Awaiting intelligence.",
}: {
  label?: string;
  message?: string;
}) {
  return (
    <div
      style={{
        padding: 24,
        borderRadius: 10,
        background: "#000000",
        color: "#ffffff",
        border: "1px solid var(--border-dark)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <span style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--muted)" }}>{label}</span>
      <DotMatrixHeading text="Investigating." dotSize={2.6} />
      <p style={{ fontSize: 12.5, color: "#c8c8c8" }}>{message}</p>
    </div>
  );
}

export function EmptyState({
  label = "NO RECORDS FOUND",
  message = "Start with something suspicious.",
  actionLabel,
  onAction,
}: {
  label?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div
      style={{
        padding: 24,
        borderRadius: 10,
        background: "#fbfbfb",
        color: "#111111",
        border: "1px solid rgba(17, 17, 17, 0.12)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        alignItems: "flex-start",
      }}
    >
      <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.14em", color: "#666666" }}>
        {label}
      </span>
      <p style={{ fontSize: 13.5, fontWeight: 600 }}>{message}</p>
      {actionLabel && onAction && (
        <SplitActionButton label={actionLabel} variant="dark" iconTone="orange" onClick={onAction} />
      )}
    </div>
  );
}

export function ErrorState({
  label = "PROVIDER UNAVAILABLE",
  message = "Some evidence could not be retrieved.",
  onRetry,
}: {
  label?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      style={{
        padding: 24,
        borderRadius: 10,
        background: "#0c0c0c",
        color: "#ffffff",
        border: "1px solid rgba(240, 65, 0, 0.55)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        alignItems: "flex-start",
      }}
    >
      <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.14em", color: "var(--orange)" }}>
        {label}
      </span>
      <p style={{ fontSize: 12.5, color: "#e5e5e5" }}>{message}</p>
      {onRetry && (
        <SplitActionButton label="Retry Request" variant="dark" iconTone="orange" onClick={onRetry} />
      )}
    </div>
  );
}
