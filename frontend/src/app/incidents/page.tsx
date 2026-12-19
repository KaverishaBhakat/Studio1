"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";
import { errorMessage, INCIDENT_SCENARIOS, noxisApi } from "@/lib/api";
import { convexQuery, getPrefs } from "@/lib/auth";

interface IncidentRow {
  _id: string;
  scenarios: string[];
  status: string;
  createdAt: number;
  scanId?: string;
}

export default function IncidentsPage() {
  const router = useRouter();
  const [scanId, setScanId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>(["message_received"]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<IncidentRow[] | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("scanId");
    if (id && /^[a-z0-9]{10,64}$/i.test(id)) setScanId(id);
    void convexQuery<IncidentRow[]>("incidents:mine").then(setExisting).catch(() => setExisting([]));
  }, []);

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!selected.length) {
      setError("Select at least one situation.");
      return;
    }
    setBusy(true);
    try {
      const res = await noxisApi.createIncident({
        ...(scanId ? { scanId } : {}),
        scenarios: selected,
        language: getPrefs().language,
        timeline: note.trim() ? [{ at: Date.now(), description: note.trim().slice(0, 500) }] : [],
      });
      router.push(`/incidents/${encodeURIComponent(res.incidentId)}`);
    } catch (err) {
      setError(errorMessage(err, "Could not create the incident."));
      setBusy(false);
    }
  };

  return (
    <AppShell title="NOXIS Recovery">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">08 / NOXIS RECOVERY</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Act quickly. Recover safely.</h1>
          <p className="nx-card-p">
            Tell us what happened. You will get prioritised steps, an evidence checklist and official contacts. In India, for financial fraud call <strong>1930</strong> or report at cybercrime.gov.in as soon as possible.
          </p>
          {scanId && <p className="nx-card-p">Linked investigation: <Link href={`/reports/${encodeURIComponent(scanId)}`} style={{ color: "var(--orange)" }}>{scanId.slice(0, 12)}…</Link></p>}
        </div>

        <form onSubmit={(e) => void handleCreate(e)} className="nx-bento nx-bento--white" style={{ gap: 12 }}>
          <span className="nx-tag nx-tag--light">WHAT HAPPENED? (SELECT ALL THAT APPLY)</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8 }}>
            {INCIDENT_SCENARIOS.map((s) => (
              <label key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, padding: "8px 10px", border: "1px solid #e4e4e4", borderRadius: 6, cursor: "pointer", background: selected.includes(s.id) ? "#f4f4f4" : "#fff" }}>
                <input type="checkbox" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />
                {s.label}
              </label>
            ))}
          </div>
          <label style={{ fontSize: 11.5, fontWeight: 600 }}>
            Optional note for your timeline (sensitive values are redacted)
            <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid Rs 2,499 by UPI at 10:30 after a job offer message" style={{ width: "100%", marginTop: 6, padding: 10, borderRadius: 8, border: "1px solid #ccc", fontFamily: "var(--mono)", fontSize: 12 }} />
          </label>
          {error && <p role="alert" style={{ fontSize: 12, color: "var(--orange)" }}>{error}</p>}
          <button type="submit" className="nx-btn-dark" disabled={busy} style={{ width: "fit-content" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>{busy ? "Generating…" : "Generate Recovery Plan"}</span>
          </button>
        </form>

        <div className="nx-bento nx-bento--soft">
          <span className="nx-tag nx-tag--light">YOUR INCIDENTS ({existing?.length ?? 0})</span>
          {existing === null ? (
            <p className="nx-card-p">Loading…</p>
          ) : !existing.length ? (
            <p className="nx-card-p">No incidents yet.</p>
          ) : (
            existing.map((i) => (
              <div key={i._id} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.08)", gap: 8 }}>
                <span>{i.scenarios.map((x) => x.replace(/_/g, " ")).join(", ")} · <strong>{i.status}</strong> · {new Date(i.createdAt).toLocaleString()}</span>
                <Link href={`/incidents/${encodeURIComponent(i._id)}`} style={{ fontWeight: 600 }}>Open →</Link>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
