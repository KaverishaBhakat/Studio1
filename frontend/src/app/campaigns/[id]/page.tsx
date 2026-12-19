"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { errorMessage, noxisApi } from "@/lib/api";

interface GNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: { label: string; kind: string; scanId?: string; category?: string };
}
interface GEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  data: { type: string; basis: "exact" | "inferred" | "reviewed" | string; strength?: number; signals?: string[]; similarity?: number | null; evidenceIds?: string[] };
}

const BASIS_STYLE: Record<string, { stroke: string; dash?: string; label: string }> = {
  exact: { stroke: "#111", label: "Exact match" },
  reviewed: { stroke: "#f04100", label: "Reviewed relationship" },
  inferred: { stroke: "#888", dash: "6 5", label: "Inferred (similarity) — not proof" },
};
const KIND_FILL: Record<string, string> = { campaign: "#f04100", report: "#111", domain: "#fff", pattern: "#e8e8e8", phone: "#fff", upi: "#fff" };
const W = 900;
const H = 520;

export default function CampaignGraphPage() {
  const params = useParams<{ id: string }>();
  const campaignId = params?.id ?? "";
  const [nodes, setNodes] = useState<GNode[]>([]);
  const [edges, setEdges] = useState<GEdge[]>([]);
  const [campaign, setCampaign] = useState<{ name?: string; categories?: string[] } | null>(null);
  const [meta, setMeta] = useState<Record<string, unknown>>({});
  const [selected, setSelected] = useState<{ kind: "node"; v: GNode } | { kind: "edge"; v: GEdge } | null>(null);
  const [show, setShow] = useState<Record<string, boolean>>({ exact: true, reviewed: true, inferred: true });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    noxisApi
      .getCampaignGraph(campaignId)
      .then((res) => {
        setNodes(res.nodes as unknown as GNode[]);
        setEdges(res.edges as unknown as GEdge[]);
        setMeta(res.metadata ?? {});
        setCampaign((res as unknown as { campaign?: { name?: string; categories?: string[] } }).campaign ?? null);
      })
      .catch((err) => setError(errorMessage(err, "Graph unavailable.")))
      .finally(() => setLoading(false));
  }, [campaignId]);

  useEffect(() => {
    if (campaignId) load();
  }, [campaignId, load]);

  // Fit pre-computed (React Flow style) positions into the SVG viewport.
  const fitted = useMemo(() => {
    if (!nodes.length) return new Map<string, { x: number; y: number }>();
    const xs = nodes.map((n) => n.position.x);
    const ys = nodes.map((n) => n.position.y);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const sx = (W - 160) / Math.max(1, maxX - minX);
    const sy = (H - 100) / Math.max(1, maxY - minY);
    return new Map(nodes.map((n) => [n.id, { x: 80 + (n.position.x - minX) * sx, y: 50 + (n.position.y - minY) * (maxY === minY ? 0 : sy) + (maxY === minY ? H / 2 - 50 : 0) }]));
  }, [nodes]);

  const visibleEdges = edges.filter((e) => show[e.data.basis] ?? true);

  const onWheel = (e: React.WheelEvent) => {
    const k = Math.min(3, Math.max(0.4, view.k * (e.deltaY < 0 ? 1.12 : 0.9)));
    setView((v) => ({ ...v, k }));
  };

  return (
    <AppShell title={`NOXIS Nexus // ${campaign?.name ?? campaignId.slice(0, 10)}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">CAMPAIGN GRAPH · {campaign?.categories?.join(", ") ?? "—"}</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>{campaign?.name ?? "Campaign"}</h1>
          <p className="nx-card-p">
            Nodes {nodes.length} · Edges {edges.length} · exact {String(meta.exactMatches ?? 0)} · reviewed {String(meta.reviewedMatches ?? 0)} · inferred {String(meta.inferredMatches ?? 0)}
            {meta.truncated ? " · truncated at 50 nodes" : ""}
          </p>
          <p className="nx-card-p" style={{ fontSize: 10.5 }}>Similarity and shared indicators suggest a relationship; they do not prove common criminal ownership. Other users&apos; reports appear only as redacted nodes.</p>
        </div>

        {error && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12 }}>{error}</p>
            <button type="button" className="nx-btn-light" onClick={load}><span>Retry</span></button>
          </div>
        )}

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-8" style={{ gap: 10 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 11.5 }}>
              {Object.entries(BASIS_STYLE).map(([b, st]) => (
                <label key={b} style={{ display: "flex", gap: 5, alignItems: "center" }}>
                  <input type="checkbox" checked={show[b]} onChange={(e) => setShow((s) => ({ ...s, [b]: e.target.checked }))} />
                  <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={st.stroke} strokeWidth="2" strokeDasharray={st.dash} /></svg>
                  {st.label}
                </label>
              ))}
              <span style={{ flex: 1 }} />
              <button type="button" className="nx-btn-light" onClick={() => setView((v) => ({ ...v, k: Math.min(3, v.k * 1.2) }))} aria-label="Zoom in"><span>+</span></button>
              <button type="button" className="nx-btn-light" onClick={() => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.2) }))} aria-label="Zoom out"><span>−</span></button>
              <button type="button" className="nx-btn-light" onClick={() => setView({ x: 0, y: 0, k: 1 })}><span>Reset</span></button>
            </div>
            {loading ? (
              <p className="nx-card-p">Loading graph…</p>
            ) : !nodes.length ? (
              <p className="nx-card-p">This campaign has no graph entities.</p>
            ) : (
              <svg
                role="img"
                aria-label="Campaign relationship graph"
                viewBox={`0 0 ${W} ${H}`}
                style={{ width: "100%", height: "auto", border: "1px solid #eee", borderRadius: 8, background: "#fafafa", cursor: drag.current ? "grabbing" : "grab", touchAction: "none" }}
                onWheel={onWheel}
                onPointerDown={(e) => {
                  drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
                }}
                onPointerMove={(e) => {
                  if (!drag.current) return;
                  const d = drag.current;
                  setView((v) => ({ ...v, x: d.vx + (e.clientX - d.x) / v.k, y: d.vy + (e.clientY - d.y) / v.k }));
                }}
                onPointerUp={() => (drag.current = null)}
                onPointerLeave={() => (drag.current = null)}
              >
                <g transform={`translate(${W / 2} ${H / 2}) scale(${view.k}) translate(${-W / 2 + view.x} ${-H / 2 + view.y})`}>
                  {visibleEdges.map((e) => {
                    const a = fitted.get(e.source);
                    const b = fitted.get(e.target);
                    if (!a || !b) return null;
                    const st = BASIS_STYLE[e.data.basis] ?? BASIS_STYLE.inferred;
                    const isSel = selected?.kind === "edge" && selected.v.id === e.id;
                    return (
                      <g key={e.id} onClick={(ev) => { ev.stopPropagation(); setSelected({ kind: "edge", v: e }); }} style={{ cursor: "pointer" }}>
                        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} />
                        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={st.stroke} strokeWidth={isSel ? 3.5 : 1.8} strokeDasharray={st.dash} />
                        <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} fontSize={9} textAnchor="middle" fill="#666">{e.label.replace(/_/g, " ")}</text>
                      </g>
                    );
                  })}
                  {nodes.map((n) => {
                    const p = fitted.get(n.id)!;
                    const isSel = selected?.kind === "node" && selected.v.id === n.id;
                    const dark = n.data.kind === "report" || n.data.kind === "campaign";
                    return (
                      <g key={n.id} transform={`translate(${p.x} ${p.y})`} onClick={(ev) => { ev.stopPropagation(); setSelected({ kind: "node", v: n }); }} style={{ cursor: "pointer" }}>
                        <circle r={n.data.kind === "campaign" ? 18 : 13} fill={KIND_FILL[n.data.kind] ?? "#fff"} stroke={isSel ? "#f04100" : "#111"} strokeWidth={isSel ? 3 : 1.5} />
                        <text y={n.data.kind === "campaign" ? 32 : 27} fontSize={10} textAnchor="middle" fill="#111">{n.data.label.slice(0, 28)}</text>
                        <text y={4} fontSize={8} textAnchor="middle" fill={dark ? "#fff" : "#111"}>{n.data.kind.slice(0, 4).toUpperCase()}</text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}
            <p className="nx-card-p" style={{ fontSize: 10.5 }}>Drag to pan · scroll or +/− to zoom · click a node or edge to inspect.</p>
          </div>

          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">EVIDENCE INSPECTOR</span>
            {!selected ? (
              <p className="nx-card-p">Select a node or relationship.</p>
            ) : selected.kind === "node" ? (
              <div style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <strong>{selected.v.data.label}</strong>
                <span>Kind: {selected.v.data.kind}</span>
                {selected.v.data.category && <span>Category: {selected.v.data.category}</span>}
                <span>Connections: {edges.filter((e) => e.source === selected.v.id || e.target === selected.v.id).length}</span>
                {selected.v.data.scanId && (
                  <Link href={`/reports/${encodeURIComponent(selected.v.data.scanId)}`} style={{ fontWeight: 600 }}>Open your report →</Link>
                )}
                {selected.v.data.kind === "report" && !selected.v.data.scanId && <span style={{ color: "#666" }}>Another user&apos;s report — contents are not shared.</span>}
              </div>
            ) : (
              <div style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <strong>{selected.v.data.type.replace(/_/g, " ")}</strong>
                <span>Basis: {BASIS_STYLE[selected.v.data.basis]?.label ?? selected.v.data.basis}</span>
                {typeof selected.v.data.strength === "number" && <span>Strength: {selected.v.data.strength.toFixed(2)}</span>}
                {typeof selected.v.data.similarity === "number" && <span>Similarity: {selected.v.data.similarity.toFixed(3)} (textual, not a probability)</span>}
                {!!selected.v.data.signals?.length && <span>Signals: {selected.v.data.signals.join(", ")}</span>}
                <span>Evidence IDs: {selected.v.data.evidenceIds?.length ? selected.v.data.evidenceIds.length : "hidden or none"}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
