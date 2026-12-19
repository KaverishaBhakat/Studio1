"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, InputType, noxisApi } from "@/lib/api";
import { getPrefs } from "@/lib/auth";

const INPUT_MODES: Array<{ id: InputType; label: string }> = [
  { id: "text", label: "Text" },
  { id: "url", label: "URL" },
  { id: "screenshot", label: "Screenshot" },
  { id: "qr", label: "QR Code" },
  { id: "email", label: "Email" },
  { id: "recruitment", label: "Recruitment" },
  { id: "financial_request", label: "Payment Request" },
];

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ["image/png", "image/jpeg", "image/webp"];

export default function ScannerPage() {
  const router = useRouter();
  const [mode, setMode] = useState<InputType>("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [externalAi, setExternalAi] = useState(false);
  const [externalImage, setExternalImage] = useState(false);
  const [reputationLookup, setReputationLookup] = useState(true);
  const [veil, setVeil] = useState<{ text: string; types: string[]; count: number } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const isImage = mode === "screenshot" || mode === "qr";

  useEffect(() => {
    setExternalAi(getPrefs().externalAiDefault);
    // Prefill from ?mode= (e.g. links from other pages). Never prefill message content from the URL.
    const m = new URLSearchParams(window.location.search).get("mode") as InputType | null;
    if (m && INPUT_MODES.some((x) => x.id === m)) setMode(m);
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError("");
    const f = e.target.files?.[0] ?? null;
    if (!f) return;
    if (!ACCEPT.includes(f.type)) {
      setError("Unsupported file type. Use PNG, JPEG or WebP.");
      e.target.value = "";
      return;
    }
    if (f.size === 0) {
      setError("The selected file is empty.");
      e.target.value = "";
      return;
    }
    if (f.size > MAX_BYTES) {
      setError("File exceeds the 5 MB limit.");
      e.target.value = "";
      return;
    }
    setFile(f);
  };

  const handlePrivacyPreview = async () => {
    setError("");
    if (!text.trim()) {
      setError("Enter text to preview redaction.");
      return;
    }
    try {
      const res = await noxisApi.redactPrivacy(text);
      setVeil({ text: res.redactedText, types: res.detectedTypes, count: res.redactedCount });
    } catch (err) {
      setVeil(null);
      setError(`Privacy preview unavailable: ${errorMessage(err)}`);
    }
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (isImage && !file) {
      setError(`Upload a ${mode === "qr" ? "QR code image" : "screenshot"} to investigate.`);
      return;
    }
    if (!isImage && !text.trim()) {
      setError(mode === "url" ? "Enter a URL to investigate." : "Paste the message to investigate.");
      return;
    }
    setLoading(true);
    try {
      const created = await noxisApi.createScan({
        inputType: mode,
        text: text.trim() || undefined,
        file: isImage ? file ?? undefined : undefined,
        preferredLanguage: getPrefs().language,
        consent: { externalAi, externalImage: isImage && externalAi && externalImage, reputationLookup },
      });
      router.push(`/investigation/${encodeURIComponent(created.scanId)}`);
    } catch (err) {
      setError(errorMessage(err, "Failed to create investigation."));
      setLoading(false);
    }
  };

  return (
    <AppShell title="Multimodal Scanner">
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">02 / MULTIMODAL SCANNER</p>
          <h1 className="nx-h2" style={{ marginBottom: 6 }}>Investigate the unknown.</h1>
          <div className="nx-seg-bar" style={{ width: "fit-content", flexWrap: "wrap" }} role="tablist" aria-label="Input type">
            {INPUT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                className={`nx-seg-btn ${mode === m.id ? "is-active" : ""}`}
                onClick={() => {
                  setMode(m.id);
                  setError("");
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleLaunch(e)} className="nx-bento nx-bento--white" style={{ gap: 14 }}>
          {isImage && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600 }}>
                Upload {mode === "qr" ? "QR image" : "screenshot"} (PNG, JPEG or WebP, max 5 MB)
                <input type="file" accept={ACCEPT.join(",")} onChange={handleFile} style={{ display: "block", marginTop: 6 }} />
              </label>
              {preview && (
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt="Selected upload preview" style={{ maxWidth: 220, maxHeight: 220, borderRadius: 8, border: "1px solid #ddd" }} />
                  <button type="button" className="nx-btn-light" onClick={() => setFile(null)}>
                    <span>Remove image</span>
                  </button>
                </div>
              )}
              <p className="nx-card-p" style={{ color: "#555" }}>
                {mode === "qr"
                  ? "QR codes are decoded locally on the server. Decoded links are never opened and payments are never initiated."
                  : "Metadata (EXIF) is stripped. Text in the image is read by Gemini only if you allow image sharing below; otherwise only the optional context text is analysed."}
              </p>
            </div>
          )}

          <label style={{ fontSize: 11.5, fontWeight: 600 }}>
            {mode === "url" ? "Destination URL" : isImage ? "Optional context" : "Message / context"} ({text.length}/20000)
            <textarea
              rows={isImage ? 3 : 6}
              maxLength={20000}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setVeil(null);
              }}
              placeholder={
                mode === "url"
                  ? "https://suspicious-link.example/verify"
                  : "Paste the suspicious message, email, or recruitment offer…"
              }
              style={{ width: "100%", marginTop: 6, padding: 12, borderRadius: 8, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12.5 }}
            />
          </label>

          <fieldset style={{ border: "1px solid #e4e4e4", borderRadius: 8, padding: "10px 12px", display: "flex", gap: 18, flexWrap: "wrap", fontSize: 12 }}>
            <legend style={{ fontSize: 10.5, letterSpacing: "0.08em", padding: "0 6px" }}>CONSENT</legend>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={reputationLookup} onChange={(e) => setReputationLookup(e.target.checked)} />
              <span>Check links with Safe Browsing / VirusTotal</span>
            </label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={externalAi} onChange={(e) => setExternalAi(e.target.checked)} />
              <span>Allow Gemini analysis of redacted text</span>
            </label>
            {isImage && (
              <label style={{ display: "flex", gap: 6, alignItems: "center", opacity: externalAi ? 1 : 0.5 }}>
                <input type="checkbox" disabled={!externalAi} checked={externalImage} onChange={(e) => setExternalImage(e.target.checked)} />
                <span>Also share the image with Gemini (cannot be redacted)</span>
              </label>
            )}
          </fieldset>

          {veil && (
            <div style={{ padding: 12, borderRadius: 8, background: "#000", color: "#fff", fontSize: 12 }}>
              <div style={{ fontSize: 10, color: "var(--orange)", marginBottom: 4 }}>
                NOXIS VEIL PREVIEW · {veil.count} redacted {veil.types.length ? `(${veil.types.join(", ")})` : ""}
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{veil.text}</div>
            </div>
          )}

          {error && (
            <p role="alert" style={{ fontSize: 12, color: "var(--orange)" }}>
              {error}
            </p>
          )}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="submit" className="nx-btn-dark" disabled={loading}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{loading ? "Creating…" : "Launch Investigation"}</span>
            </button>
            {!isImage && (
              <button type="button" className="nx-btn-light" onClick={() => void handlePrivacyPreview()}>
                <span>Privacy Preview</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}
