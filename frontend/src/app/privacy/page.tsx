"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, noxisApi } from "@/lib/api";
import { getPrefs } from "@/lib/auth";

export default function PrivacyVeilPage() {
  const router = useRouter();
  const [rawText, setRawText] = useState("");
  const [analysis, setAnalysis] = useState<{ types: string[]; count: number; engine: string; limitations: string[]; entities: Array<{ type: string }> } | null>(null);
  const [redacted, setRedacted] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleRedact = async () => {
    setNotice("");
    setCopied(false);
    if (!rawText.trim()) return;
    setBusy(true);
    try {
      // Both calls return only types/positions and the redacted text; raw values are never echoed back.
      const [a, r] = await Promise.all([noxisApi.analyzePrivacy(rawText), noxisApi.redactPrivacy(rawText)]);
      setAnalysis({ types: a.detectedTypes, count: a.redactedCount, engine: a.engine, limitations: a.limitations ?? [], entities: a.entities ?? [] });
      setRedacted(r.redactedText);
    } catch (err) {
      setAnalysis(null);
      setRedacted("");
      setNotice(`NOXIS Veil is unavailable, so nothing was redacted: ${errorMessage(err)}. Do not share sensitive text until it can be checked.`);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(redacted);
      setCopied(true);
    } catch {
      setNotice("Clipboard access was blocked by the browser. Select and copy the text manually.");
    }
  };

  const investigate = async () => {
    setBusy(true);
    setNotice("");
    try {
      const prefs = getPrefs();
      const created = await noxisApi.createScan({
        inputType: "text",
        text: redacted,
        preferredLanguage: prefs.language,
        consent: { externalAi: prefs.externalAiDefault, externalImage: false, reputationLookup: true },
      });
      router.push(`/investigation/${encodeURIComponent(created.scanId)}`);
    } catch (err) {
      setNotice(errorMessage(err, "Could not start the investigation."));
      setBusy(false);
    }
  };

  return (
    <AppShell title="NOXIS Veil">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">06 / NOXIS VEIL</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Control what you expose.</h1>
          <p className="nx-card-p">
            Detect and redact OTPs, passwords, API keys, card numbers, Aadhaar/PAN, UPI IDs, emails and phone numbers (English, Hindi, Bengali). Raw text is processed in memory and not stored; it is never written to browser storage.
          </p>
        </div>

        {notice && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
          </div>
        )}

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-6">
            <span className="nx-tag nx-tag--light">01 / RAW INPUT</span>
            <textarea
              rows={9}
              aria-label="Text to redact"
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setAnalysis(null);
                setRedacted("");
              }}
              placeholder="Paste text containing OTPs, passwords or keys…"
              style={{ width: "100%", padding: 12, borderRadius: 8, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12.5 }}
            />
            <button type="button" className="nx-btn-dark" disabled={busy || !rawText.trim()} onClick={() => void handleRedact()} style={{ width: "fit-content" }}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{busy ? "Analysing…" : "Analyse & Redact"}</span>
            </button>
          </div>

          <div className="nx-bento nx-bento--dark nx-col-6">
            <span className="nx-tag nx-tag--orange">02 / SANITIZED OUTPUT</span>
            {analysis ? (
              <>
                <p style={{ fontSize: 12 }}>
                  {analysis.count} value(s) redacted · {analysis.types.length ? analysis.types.join(", ") : "no sensitive categories detected"} · engine {analysis.engine}
                </p>
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 12.5, background: "#111", padding: 12, borderRadius: 8, border: "1px solid #262626" }}>{redacted}</pre>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="nx-btn-light" onClick={() => void copy()}><span>{copied ? "Copied" : "Copy sanitized text"}</span></button>
                  <button type="button" className="nx-btn-light" disabled={busy} onClick={() => void investigate()}><span>Investigate sanitized text</span></button>
                </div>
                {!!analysis.limitations.length && (
                  <ul style={{ paddingLeft: 18, fontSize: 11, color: "#a09fa3" }}>
                    {analysis.limitations.map((l, i) => <li key={i}>{l}</li>)}
                  </ul>
                )}
              </>
            ) : (
              <p className="nx-card-p">Redacted output appears here. Detection is pattern- and model-based and can miss values; always review before sharing.</p>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
