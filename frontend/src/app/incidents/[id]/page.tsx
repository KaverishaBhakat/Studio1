"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import { errorMessage, Incident, noxisApi } from "@/lib/api";

interface Step {
  id: string;
  priority: number;
  text: string;
  textEn?: string;
}
interface Resource {
  id: string;
  name: string;
  contact: string;
  text: string;
}

export default function IncidentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const incidentId = params?.id ?? "";
  const [incident, setIncident] = useState<Incident | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(() => {
    setError("");
    noxisApi
      .getIncident(incidentId)
      .then(setIncident)
      .catch((err) => setError(errorMessage(err, "Incident unavailable.")));
  }, [incidentId]);

  useEffect(() => {
    if (incidentId) load();
  }, [incidentId, load]);

  const plan = (incident?.plan ?? {}) as {
    immediateActions?: Step[];
    recoveryChecklist?: Step[];
    evidencePreservation?: string[];
    officialResources?: Resource[];
    limitations?: string[];
    translationNote?: string | null;
  };
  const done = new Set((incident?.completedSteps as string[] | undefined) ?? []);

  const patch = async (body: Parameters<typeof noxisApi.updateIncident>[1]) => {
    setSaving(true);
    setError("");
    try {
      setIncident(await noxisApi.updateIncident(incidentId, body));
    } catch (err) {
      setError(errorMessage(err, "Update failed."));
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const toggleStep = (id: string) => {
    const next = new Set(done);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const previous = incident;
    // Optimistic: reflect the click immediately; roll back if the server rejects it.
    setIncident((cur) => (cur ? { ...cur, completedSteps: [...next] } : cur));
    void patch({ completedSteps: [...next] }).then(() => undefined, () => setIncident(previous));
  };

  const exportPdf = async () => {
    setExporting(true);
    setError("");
    try {
      const blob = await noxisApi.exportIncident(incidentId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `noxis-incident-${incidentId.slice(0, 8)}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError(errorMessage(err, "Export failed."));
    } finally {
      setExporting(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete this incident record?")) return;
    try {
      await noxisApi.deleteIncident(incidentId);
      router.push("/incidents");
    } catch (err) {
      setError(errorMessage(err, "Delete failed."));
    }
  };

  const steps = [...(plan.immediateActions ?? []), ...(plan.recoveryChecklist ?? [])];

  return (
    <AppShell title={`Incident // ${incidentId.slice(0, 10)}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark" style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <p className="nx-eyebrow">NOXIS RECOVERY / INCIDENT</p>
            <h1 className="nx-h2" style={{ marginBottom: 4 }}>{incident?.scenarios?.map((s) => s.replace(/_/g, " ")).join(" · ") ?? "Loading…"}</h1>
            <p className="nx-card-p">
              Status: <strong>{incident?.status ?? "—"}</strong> · {done.size}/{steps.length} steps done
              {incident?.scanId && (
                <> · <Link href={`/reports/${encodeURIComponent(String(incident.scanId))}`} style={{ color: "var(--orange)" }}>linked report</Link></>
              )}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="nx-btn-light" disabled={saving || !incident} onClick={() => void patch({ status: incident?.status === "open" ? "resolved" : "open" }).catch(() => undefined)}>
              <span>{incident?.status === "open" ? "Mark resolved" : "Reopen"}</span>
            </button>
            <button type="button" className="nx-btn-light" disabled={exporting || !incident} onClick={() => void exportPdf()}>
              <span>{exporting ? "Exporting…" : "Export PDF"}</span>
            </button>
            <button type="button" className="nx-btn-light" onClick={() => void remove()}><span>Delete</span></button>
          </div>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={load}><span>Retry</span></button>
          </div>
        )}

        {incident && (
          <>
            <div className="nx-grid-12">
              <div className="nx-bento nx-bento--white nx-col-7">
                <span className="nx-tag nx-tag--orange">ACTION CHECKLIST</span>
                {!steps.length ? (
                  <p className="nx-card-p">No steps generated.</p>
                ) : (
                  steps.map((s) => (
                    <label key={s.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 12.5, padding: "8px 0", borderBottom: "1px solid rgba(17,17,17,0.08)", cursor: "pointer", opacity: saving ? 0.7 : 1 }}>
                      <input type="checkbox" disabled={saving} checked={done.has(s.id)} onChange={() => toggleStep(s.id)} style={{ marginTop: 3 }} />
                      <span style={{ textDecoration: done.has(s.id) ? "line-through" : "none" }}>
                        {s.priority <= 2 && <strong style={{ color: "var(--orange)" }}>NOW · </strong>}
                        {s.text}
                        {s.textEn && s.textEn !== s.text && <span style={{ display: "block", color: "#777", fontSize: 11 }}>{s.textEn}</span>}
                      </span>
                    </label>
                  ))
                )}
                {plan.translationNote && <p className="nx-card-p" style={{ fontSize: 10.5 }}>{plan.translationNote}</p>}
              </div>

              <div className="nx-bento nx-bento--soft nx-col-5">
                <span className="nx-tag nx-tag--light">OFFICIAL RESOURCES</span>
                {(plan.officialResources ?? []).map((r) => (
                  <div key={r.id} style={{ fontSize: 12, padding: "6px 0", borderBottom: "1px solid rgba(17,17,17,0.08)" }}>
                    <strong>{r.name}</strong> — {r.contact}
                    <div style={{ color: "#555" }}>{r.text}</div>
                  </div>
                ))}
                <span className="nx-tag nx-tag--light" style={{ marginTop: 8 }}>PRESERVE EVIDENCE</span>
                <ul style={{ paddingLeft: 18, fontSize: 12 }}>
                  {(plan.evidencePreservation ?? []).map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              </div>
            </div>

            {!!incident.timeline?.length && (
              <div className="nx-bento nx-bento--white">
                <span className="nx-tag nx-tag--light">TIMELINE (REDACTED)</span>
                {incident.timeline.map((t, i) => (
                  <p key={i} style={{ fontSize: 12 }}>{new Date(t.at).toLocaleString()} — {t.description}</p>
                ))}
              </div>
            )}

            {!!plan.limitations?.length && (
              <div className="nx-bento nx-bento--charcoal">
                {plan.limitations.map((l, i) => <p key={i} style={{ fontSize: 12 }}>{l}</p>)}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
