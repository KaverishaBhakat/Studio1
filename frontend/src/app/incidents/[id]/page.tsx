"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function IncidentDetailPage() {
  const params = useParams<{ id: string }>();
  const incidentId = params?.id ?? "";
  const [incident, setIncident] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!incidentId) return;
    void noxisApi
      .getIncident(incidentId, getSession()?.token)
      .then(setIncident)
      .catch((err) => setError(err instanceof Error ? err.message : "Incident unavailable."));
  }, [incidentId]);

  return (
    <AppShell title={`Incident // ${incidentId}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">NOXIS RECOVERY / WORKSPACE</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>{incidentId}</h1>
          <p className="nx-card-p">
            Official reporting: Helpline 1930 · https://cybercrime.gov.in/
          </p>
        </div>

        {error ? (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
          </div>
        ) : (
          <div className="nx-bento nx-bento--white">
            <pre style={{ fontSize: 11.5, whiteSpace: "pre-wrap" }}>
              {incident ? JSON.stringify(incident, null, 2) : "Loading incident workspace..."}
            </pre>
          </div>
        )}
      </div>
    </AppShell>
  );
}
