"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function PrivacyVeilPage() {
  const router = useRouter();
  const [rawText, setRawText] = useState("");
  const [redacted, setRedacted] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const [notice, setNotice] = useState("");

  const handleRedact = async () => {
    setNotice("");
    if (!rawText.trim()) return;
    try {
      const res = await noxisApi.redactPrivacy(rawText, getSession()?.token);
      setRedacted(res.redactedText);
      setTypes(res.detectedTypes);
      setCount(res.redactedCount);
    } catch {
      const localRedacted = rawText
        .replace(/\b\d{6}\b/g, "[REDACTED_OTP]")
        .replace(/\b(sk_live_[A-Za-z0-9_]+|gnf_live_[A-Za-z0-9_]+)\b/g, "[REDACTED_API_KEY]");
      setRedacted(localRedacted);
      setTypes(["OTP / Token (Local Fallback)"]);
      setCount(localRedacted === rawText ? 0 : 1);
      setNotice("Backend offline — applied local regex fallback redaction.");
    }
  };

  return (
    <AppShell title="NOXIS Veil">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">06 / NOXIS VEIL</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Control what you expose.</h1>
          <p className="nx-card-p">
            Inspect and redact OTPs, passwords, API keys, and financial identifiers before investigation. Unredacted text is never persisted in browser storage.
          </p>
        </div>

        {notice && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
          </div>
        )}

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">INPUT TEXT</span>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste text containing potential OTPs, keys, or account numbers..."
              style={{ padding: 12, borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12.5 }}
            />
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" className="nx-btn-dark" onClick={() => void handleRedact()}>
                <span className="nx-btn-dark__sq"><Chevron /></span>
                <span>Analyze & Redact</span>
              </button>
              <button
                type="button"
                className="nx-btn-light"
                onClick={() => {
                  setRawText("");
                  setRedacted("");
                  setTypes([]);
                  setCount(0);
                }}
              >
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-6">
            <span className="nx-tag nx-tag--orange">REDACTED OUTPUT ({count})</span>
            <p style={{ fontSize: 12.5, lineHeight: 1.6, minHeight: 90 }}>
              {redacted || "Run Analyze & Redact to preview sanitized output."}
            </p>
            {types.length > 0 && (
              <p style={{ fontSize: 11, color: "#555" }}>Detected: {types.join(", ")}</p>
            )}
            {redacted && (
              <button
                type="button"
                className="nx-btn-light"
                style={{ width: "fit-content" }}
                onClick={() => router.push("/scanner")}
              >
                <span>Investigate Sanitized Content →</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
