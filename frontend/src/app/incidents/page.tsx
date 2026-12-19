"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

const INCIDENT_SCENARIOS = [
  "Received suspicious message",
  "Clicked suspicious link",
  "Shared credentials",
  "Shared OTP",
  "Made payment",
  "Suspected account compromise",
  "Exposed personal information",
];

export default function IncidentsPage() {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(["Clicked suspicious link"]);
  const [note, setNote] = useState("");
  const [plan, setPlan] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  const toggle = (item: string) => {
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!selected.length) return;
    try {
      const session = getSession();
      const res = await noxisApi.createIncident(
        {
          scenarios: selected,
          language: session?.language ?? "en",
          timeline: note.trim()
            ? [{ at: new Date().toISOString(), description: note.trim() }]
            : [],
        },
        session?.token
      );
      if (res.incidentId) {
        router.push(`/incidents/${encodeURIComponent(res.incidentId)}`);
        return;
      }
      setPlan(res.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach backend incident planner.");
    }
  };

  return (
    <AppShell title="NOXIS Recovery">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">08 / NOXIS RECOVERY</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Act quickly. Recover intelligently.</h1>
          <p className="nx-card-p">
            If financial loss occurred, contact your bank or payment provider immediately. In India, call cybercrime helpline <strong>1930</strong> or report at <strong>https://cybercrime.gov.in/</strong>.
          </p>
        </div>

        <form onSubmit={handleCreate} className="nx-bento nx-bento--white">
          <span className="nx-tag nx-tag--light">SELECT INCIDENT SCENARIOS</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {INCIDENT_SCENARIOS.map((sc) => {
              const active = selected.includes(sc);
              return (
                <button
                  key={sc}
                  type="button"
                  onClick={() => toggle(sc)}
                  className={`nx-seg-btn ${active ? "is-active" : ""}`}
                  style={{ border: "1px solid #ccc" }}
                >
                  {sc}
                </button>
              );
            })}
          </div>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Brief timeline note (redacted automatically)..."
            style={{ padding: 12, borderRadius: 6, border: "1px solid #ccc", fontFamily: "var(--mono)" }}
          />
          {error && <p style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
          <button type="submit" className="nx-btn-dark" style={{ width: "fit-content" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Generate Recovery Plan</span>
          </button>
        </form>

        {plan && (
          <div className="nx-bento nx-bento--soft">
            <span className="nx-tag nx-tag--orange">RECOVERY PLAN</span>
            <pre style={{ fontSize: 11.5, whiteSpace: "pre-wrap" }}>
              {JSON.stringify(plan, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </AppShell>
  );
}
