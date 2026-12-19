"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

const INPUT_MODES = [
  { id: "text", label: "Text" },
  { id: "url", label: "URL" },
  { id: "screenshot", label: "Screenshot" },
  { id: "qr", label: "QR Code" },
  { id: "email", label: "Email" },
  { id: "recruitment", label: "Recruitment" },
] as const;

export default function ScannerPage() {
  const router = useRouter();
  const [mode, setMode] = useState<(typeof INPUT_MODES)[number]["id"]>("text");
  const [text, setText] = useState("");
  const [imageBase64, setImageBase64] = useState<string | undefined>();
  const [externalAi, setExternalAi] = useState(false);
  const [reputationLookup, setReputationLookup] = useState(true);
  const [privacyPreview, setPrivacyPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("File exceeds 5 MB limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      setImageBase64(result.split(",")[1]);
    };
    reader.readAsDataURL(file);
  };

  const handlePrivacyPreview = async () => {
    setError("");
    try {
      const res = await noxisApi.redactPrivacy(text, getSession()?.token);
      setPrivacyPreview(res.redactedText);
    } catch {
      setPrivacyPreview(
        text.replace(/\b\d{6}\b/g, "[REDACTED_OTP]")
      );
    }
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!text.trim() && !imageBase64) {
      setError("Provide text, a URL, or an image to investigate.");
      return;
    }
    setLoading(true);
    try {
      const session = getSession();
      const created = await noxisApi.createScan(
        {
          inputType: mode,
          text: text.trim() || undefined,
          imageBase64,
          language: session?.language ?? "en",
          consent: {
            externalAi,
            externalImage: Boolean(imageBase64 && externalAi),
            reputationLookup,
          },
        },
        session?.token
      );
      router.push(`/investigation/${encodeURIComponent(created.scanId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create investigation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell title="Multimodal Scanner">
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">02 / MULTIMODAL SCANNER</p>
          <h1 className="nx-h2" style={{ marginBottom: 6 }}>Investigate the unknown.</h1>
          <div className="nx-seg-bar" style={{ width: "fit-content" }}>
            {INPUT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`nx-seg-btn ${mode === m.id ? "is-active" : ""}`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleLaunch} className="nx-bento nx-bento--white" style={{ gap: 14 }}>
          {(mode === "screenshot" || mode === "qr") && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600 }}>
                Upload {mode === "qr" ? "QR Image" : "Screenshot"} (max 5 MB)
                <input type="file" accept="image/*" onChange={handleFile} style={{ display: "block", marginTop: 6 }} />
              </label>
              {imageBase64 && (
                <button
                  type="button"
                  onClick={() => setImageBase64(undefined)}
                  style={{ width: "fit-content", fontSize: 11, cursor: "pointer" }}
                >
                  Remove image
                </button>
              )}
            </div>
          )}

          <label style={{ fontSize: 11.5, fontWeight: 600 }}>
            {mode === "url" ? "Destination URL" : "Message / Context"} ({text.length}/20000)
            <textarea
              rows={5}
              maxLength={20000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                mode === "url"
                  ? "https://suspicious-link.example/verify"
                  : "Paste suspicious message, email, or recruitment offer..."
              }
              style={{
                width: "100%",
                marginTop: 6,
                padding: 12,
                borderRadius: 8,
                border: "1px solid #ccc",
                fontFamily: "var(--mono)",
                fontSize: 12.5,
              }}
            />
          </label>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 12 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={reputationLookup} onChange={(e) => setReputationLookup(e.target.checked)} />
              <span>Reputation lookup</span>
            </label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={externalAi} onChange={(e) => setExternalAi(e.target.checked)} />
              <span>Allow external AI synthesis</span>
            </label>
          </div>

          {privacyPreview !== null && (
            <div style={{ padding: 12, borderRadius: 8, background: "#000", color: "#fff", fontSize: 12 }}>
              <div style={{ fontSize: 10, color: "var(--orange)", marginBottom: 4 }}>NOXIS VEIL PREVIEW</div>
              {privacyPreview}
            </div>
          )}

          {error && <p style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="submit" className="nx-btn-dark" disabled={loading}>
              <span className="nx-btn-dark__sq"><Chevron /></span>
              <span>{loading ? "Creating..." : "Launch Investigation"}</span>
            </button>
            <button type="button" className="nx-btn-light" onClick={() => void handlePrivacyPreview()}>
              <span>Privacy Preview</span>
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
