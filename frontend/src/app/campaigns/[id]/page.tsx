"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function CampaignGraphPage() {
  const params = useParams<{ id: string }>();
  const campaignId = params?.id ?? "";
  const [nodes, setNodes] = useState<Array<Record<string, unknown>>>([]);
  const [edges, setEdges] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!campaignId) return;
    void noxisApi
      .getCampaignGraph(campaignId, getSession()?.token)
      .then((res) => {
        setNodes(res.nodes ?? []);
        setEdges(res.edges ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Graph unavailable."));
  }, [campaignId]);

  return (
    <AppShell title={`NOXIS Nexus // ${campaignId}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">CAMPAIGN GRAPH</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>{campaignId}</h1>
          <p className="nx-card-p">Nodes: {nodes.length} · Edges: {edges.length}</p>
        </div>

        {error && (
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
          </div>
        )}

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--dark nx-col-8" style={{ minHeight: 320 }}>
            <span className="nx-tag">GRAPH NODES</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {nodes.map((n, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelected(n)}
                  className="nx-btn-dark"
                  style={{ height: 36, padding: "0 12px" }}
                >
                  {String(n.label ?? n.id ?? `Node ${idx + 1}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">EVIDENCE INSPECTOR</span>
            {selected ? (
              <pre style={{ fontSize: 11, whiteSpace: "pre-wrap" }}>
                {JSON.stringify(selected, null, 2)}
              </pre>
            ) : (
              <p className="nx-card-p">Select a node to inspect relationship evidence.</p>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
