"use client";

import React from "react";

/** Live page inspection produced by NOXIS Core (backend/ai/app/services/site_inspector.py). */
export interface SiteInspection {
  url: string;
  finalUrl: string | null;
  domain: string;
  hostUnicode?: string;
  verdict: "dangerous" | "suspicious" | "caution" | "likely_safe" | "unknown";
  verdictText: string;
  riskScore: number;
  safetyScore: number | null;
  categories: { id: string; label: string; risk: number | null; signals: number }[];
  signals: { category: string; severity: Sev; title: string; detail: string; evidence?: string; positive?: boolean }[];
  ai: {
    status: "ok" | "unavailable";
    reason?: string;
    verdict?: string;
    confidence?: number;
    siteType?: string;
    purpose?: string;
    impersonatedBrand?: string | null;
    summary?: string;
    reasons?: { title: string; detail: string; severity: string; excerpt?: string | null }[];
    advice?: string[];
  };
  connection: {
    status: string;
    reason?: string;
    httpStatus?: number;
    elapsedMs?: number;
    serverIp?: string;
    server?: string;
    securityHeaders?: Record<string, boolean>;
    tls: { valid?: boolean; error?: string; issuer?: string; protocol?: string; expiresInDays?: number; validDays?: number } | null;
    redirects: { url: string; status: number }[];
  };
  domainInfo: {
    registrable: string;
    official: boolean;
    punycode?: boolean;
    rdap: { status: string; reason?: string; registrar?: string | null; created?: string | null; expires?: string | null; ageDays?: number; expiresInDays?: number };
  };
  page: null | {
    title: string;
    siteName?: string;
    wordCount: number;
    links: { total: number; internal: number; external: number; empty: number; javascript: number };
    forms: { method: string; action: string; actionExternal: boolean; actionInsecure: boolean; fieldCount: number; sensitiveFields: string[] }[];
    fieldKinds: Record<string, number>;
    scripts: { external: number; inline: number; thirdPartyDomains: string[] };
    iframes: { total: number; hidden: number };
    obfuscation: Record<string, number>;
    keywordHits: { indicator: string; count: number; terms: string[]; excerpt: string; severity: number }[];
    brandsMentioned?: string[];
    textPreview?: string;
  };
  limitations: string[];
  evidenceCoverage: Record<string, boolean>;
  timings?: Record<string, number>;
  disclaimer?: string;
}

type Sev = "critical" | "high" | "medium" | "low" | "info";

// Status colours (validated on the dark surface); always paired with a text label.
const STATUS = { good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#dc3c3d" };
const SERIES = ["#338ced", "#e76624", "#00a888"];
const SURFACE = "#191919";
const TRACK = "#2c2c2c";
const TEXT = "#efefef";
const TEXT_2 = "#9c9c9c";

const VERDICT: Record<string, { label: string; color: string }> = {
  dangerous: { label: "DANGEROUS", color: STATUS.critical },
  suspicious: { label: "SUSPICIOUS", color: STATUS.serious },
  caution: { label: "CAUTION", color: STATUS.warning },
  likely_safe: { label: "LIKELY SAFE", color: STATUS.good },
  unknown: { label: "UNVERIFIED", color: TEXT_2 },
  insufficient_evidence: { label: "INSUFFICIENT EVIDENCE", color: TEXT_2 },
};
const SEV: Record<Sev, { label: string; color: string }> = {
  critical: { label: "CRITICAL", color: STATUS.critical },
  high: { label: "HIGH", color: STATUS.serious },
  medium: { label: "MEDIUM", color: STATUS.warning },
  low: { label: "LOW", color: "#c9c9c9" },
  info: { label: "INFO", color: TEXT_2 },
};

const riskColor = (r: number | null) => (r === null ? TEXT_2 : r >= 80 ? STATUS.critical : r >= 55 ? STATUS.serious : r >= 30 ? STATUS.warning : STATUS.good);
const riskWord = (r: number | null) => (r === null ? "NO DATA" : r >= 80 ? "SEVERE" : r >= 55 ? "HIGH" : r >= 30 ? "ELEVATED" : r > 0 ? "LOW" : "NONE FOUND");

function Panel({ title, children, wide }: { title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <section style={{ gridColumn: wide ? "1 / -1" : undefined, background: SURFACE, border: "1px solid #262626", borderRadius: 10, padding: 16, color: TEXT, minWidth: 0 }}>
      <h3 style={{ fontFamily: "var(--mono)", fontSize: 10.5, letterSpacing: "0.12em", color: TEXT_2, margin: "0 0 12px", fontWeight: 600 }}>{title}</h3>
      {children}
    </section>
  );
}

function Row({ k, v, tone }: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", borderBottom: "1px solid #242424", fontSize: 12 }}>
      <span style={{ color: TEXT_2 }}>{k}</span>
      <span style={{ color: tone ?? TEXT, textAlign: "right", wordBreak: "break-word", minWidth: 0 }}>{v}</span>
    </div>
  );
}

function Tag({ color, children, testId }: { color: string; children: React.ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "var(--mono)", fontSize: 10, letterSpacing: "0.08em", color: TEXT, whiteSpace: "nowrap" }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: color, flex: "none" }} />
      {children}
    </span>
  );
}

function Gauge({ score, color }: { score: number | null; color: string }) {
  const r = 70, cx = 90, cy = 86;
  const pt = (p: number) => [cx + r * Math.cos(Math.PI * (1 - p)), cy - r * Math.sin(Math.PI * (1 - p))];
  const [x0, y0] = pt(0);
  const [x1, y1] = pt(1);
  const [xp, yp] = pt(score === null ? 0 : Math.max(0.001, Math.min(1, score / 100)));
  return (
    <svg viewBox="0 0 180 104" width="100%" style={{ maxWidth: 240 }} role="img" aria-label={`Safety score ${score ?? "unavailable"} out of 100`}>
      <title>{`Safety score: ${score ?? "unavailable"} / 100`}</title>
      <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`} fill="none" stroke={TRACK} strokeWidth={12} strokeLinecap="round" />
      {score !== null && <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${xp} ${yp}`} fill="none" stroke={color} strokeWidth={12} strokeLinecap="round" />}
      <text x={cx} y={cy - 14} textAnchor="middle" fill={TEXT} style={{ font: "700 34px var(--mono)" }}>{score ?? "—"}</text>
      <text x={cx} y={cy + 6} textAnchor="middle" fill={TEXT_2} style={{ font: "500 9.5px var(--mono)", letterSpacing: "0.1em" }}>SAFETY / 100</text>
    </svg>
  );
}

function Bar({ pct, color, h = 8 }: { pct: number; color: string; h?: number }) {
  return (
    <div style={{ height: h, background: TRACK, borderRadius: 4, overflow: "hidden" }}>
      {pct > 0 && <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, height: "100%", background: color, borderRadius: 4 }} />}
    </div>
  );
}

function Signals({ items }: { items: SiteInspection["signals"] }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      {items.map((s, i) => {
        const m = s.positive ? { label: "GOOD", color: STATUS.good } : SEV[s.severity];
        return (
          <li key={i} style={{ borderLeft: `3px solid ${m.color}`, paddingLeft: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
              <strong style={{ fontSize: 12.5 }}>{s.title}</strong>
              <Tag color={m.color}>{m.label}</Tag>
            </div>
            <p style={{ fontSize: 11.5, color: "#cfcfcf", margin: "3px 0 0", lineHeight: 1.5 }}>{s.detail}</p>
            {s.evidence && <p style={{ fontSize: 11, color: TEXT_2, margin: "3px 0 0", fontStyle: "italic" }}>&ldquo;{s.evidence}&rdquo;</p>}
          </li>
        );
      })}
    </ul>
  );
}

export default function SiteInspectionPanel({ data, title = "LIVE SITE INSPECTION" }: { data: SiteInspection; title?: string }) {
  const vm = VERDICT[data.verdict] ?? VERDICT.unknown;
  const warnings = data.signals.filter((s) => !s.positive && s.severity !== "info");
  const goods = data.signals.filter((s) => s.positive || s.severity === "info");
  const tls = data.connection.tls;
  const rd = data.domainInfo.rdap;
  const pg = data.page;
  const ai = data.ai;
  const linkParts = pg
    ? [
        { name: "Same site", value: pg.links.internal, color: SERIES[0] },
        { name: "Other sites", value: pg.links.external, color: SERIES[1] },
        { name: "Dead (#/js)", value: pg.links.empty + pg.links.javascript, color: SERIES[2] },
      ]
    : [];
  const linkTotal = linkParts.reduce((a, p) => a + p.value, 0);
  const kwMax = pg?.keywordHits.length ? Math.max(...pg.keywordHits.map((h) => h.count)) : 1;

  return (
    <div data-testid="site-inspection" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 420px), 1fr))", gap: 12 }}>
      <section style={{ gridColumn: "1 / -1", background: SURFACE, border: `1px solid ${vm.color}`, borderRadius: 10, padding: 18, color: TEXT,
                        display: "grid", gridTemplateColumns: "minmax(160px, 240px) 1fr", gap: 20, alignItems: "center" }}>
        <Gauge score={data.verdict === "unknown" ? null : data.safetyScore} color={vm.color} />
        <div style={{ minWidth: 0 }}>
          <p style={{ fontFamily: "var(--mono)", fontSize: 10.5, letterSpacing: "0.12em", color: TEXT_2, margin: "0 0 8px" }}>{title}</p>
          <Tag color={vm.color} testId="site-verdict">{vm.label}</Tag>
          <p style={{ fontSize: 18, fontWeight: 700, margin: "8px 0 4px", lineHeight: 1.3 }}>{data.verdictText}</p>
          <p style={{ fontSize: 12, color: TEXT_2, margin: 0, wordBreak: "break-all" }}>
            {data.hostUnicode || data.domain}
            {data.finalUrl && data.finalUrl !== data.url ? ` → ${data.finalUrl}` : ""}
          </p>
          {ai.status === "ok" && ai.summary && <p style={{ fontSize: 13, margin: "10px 0 0", lineHeight: 1.55 }}>{ai.summary}</p>}
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
            {Object.entries(data.evidenceCoverage).map(([k, ok]) => (
              <Tag key={k} color={ok ? STATUS.good : TEXT_2}>{k.toUpperCase()} {ok ? "CHECKED" : "UNAVAILABLE"}</Tag>
            ))}
          </div>
          <p style={{ fontSize: 10.5, color: TEXT_2, margin: "10px 0 0" }}>
            Fetched and analysed on NOXIS Core; your browser did not open the site. Nothing on the page was executed.
          </p>
        </div>
      </section>

      <Panel title="RISK BY CATEGORY">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {data.categories.map((c) => (
            <div key={c.id} title={`${c.label}: ${c.risk === null ? "not available" : `${c.risk}/100`} · ${c.signals} warning signal(s)`}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 4 }}>
                <span>{c.label}</span>
                <span style={{ color: TEXT_2, fontFamily: "var(--mono)", fontSize: 10.5 }}>{c.risk === null ? "NO DATA" : `${c.risk} · ${riskWord(c.risk)}`}</span>
              </div>
              {c.risk === null ? (
                <div style={{ height: 8, borderRadius: 4, backgroundImage: "repeating-linear-gradient(45deg, #3a3a3a 0 3px, transparent 3px 7px)" }} />
              ) : (
                <Bar pct={c.risk} color={riskColor(c.risk)} />
              )}
            </div>
          ))}
          <p style={{ fontSize: 10.5, color: TEXT_2, margin: 0 }}>Bar length = risk found in that area (0–100). Hatched = check unavailable, not counted as safe.</p>
        </div>
      </Panel>

      <Panel title="AI ASSESSMENT · GEMINI">
        {ai.status === "ok" ? (
          <>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <Tag color={(VERDICT[ai.verdict ?? "unknown"] ?? VERDICT.unknown).color}>{(ai.verdict ?? "").replace(/_/g, " ").toUpperCase()}</Tag>
              <span style={{ fontSize: 11, color: TEXT_2 }}>confidence {Math.round((ai.confidence ?? 0) * 100)}%</span>
            </div>
            <div style={{ margin: "8px 0 10px" }}><Bar pct={(ai.confidence ?? 0) * 100} color={SERIES[0]} h={6} /></div>
            {ai.siteType && <Row k="Site type" v={ai.siteType} />}
            {ai.purpose && <Row k="What it wants" v={ai.purpose} />}
            {ai.impersonatedBrand && <Row k="Imitates" v={ai.impersonatedBrand} tone={STATUS.serious} />}
            <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
              {(ai.reasons ?? []).map((x, i) => (
                <li key={i} style={{ fontSize: 11.5 }}>
                  <strong>{x.title}</strong> <span style={{ color: TEXT_2 }}>({x.severity})</span>
                  <div style={{ color: "#cfcfcf", lineHeight: 1.5 }}>{x.detail}</div>
                  {x.excerpt && <div style={{ color: TEXT_2, fontStyle: "italic" }}>&ldquo;{x.excerpt}&rdquo;</div>}
                </li>
              ))}
            </ul>
            {!!ai.advice?.length && (
              <ul style={{ margin: "10px 0 0", paddingLeft: 16, fontSize: 11.5, lineHeight: 1.6 }}>{ai.advice.map((a, i) => <li key={i}>{a}</li>)}</ul>
            )}
            <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 10 }}>Advisory only: the AI view cannot make a site “dangerous” by itself. Quotes are checked against the page.</p>
          </>
        ) : (
          <p style={{ fontSize: 12, color: STATUS.warning, lineHeight: 1.55 }}>
            AI review of the page was not available ({ai.reason ?? "not run"}). The verdict uses deterministic checks only.
          </p>
        )}
      </Panel>

      <Panel title={`WARNING SIGNALS (${warnings.length})`} wide>
        {warnings.length ? <Signals items={warnings} /> : <p style={{ fontSize: 12, color: TEXT_2 }}>No warning signals on the page.</p>}
        {!!goods.length && (
          <details style={{ marginTop: 12 }}>
            <summary style={{ fontSize: 11.5, color: TEXT_2, cursor: "pointer" }}>Reassuring or neutral facts ({goods.length})</summary>
            <div style={{ marginTop: 10 }}><Signals items={goods} /></div>
          </details>
        )}
      </Panel>

      <Panel title="CONNECTION & CERTIFICATE">
        <Row k="Fetch" v={data.connection.status === "ok" ? `HTTP ${data.connection.httpStatus} · ${data.connection.elapsedMs} ms` : `${data.connection.status} ${data.connection.reason ?? ""}`}
             tone={data.connection.status === "ok" ? TEXT : STATUS.warning} />
        {data.connection.serverIp && <Row k="Server IP" v={data.connection.serverIp} />}
        {data.connection.server && <Row k="Server software" v={data.connection.server} />}
        <Row k="HTTPS" v={tls ? (tls.valid ? "Valid certificate" : `INVALID — ${tls.error ?? ""}`) : "Not encrypted / not checked"} tone={tls?.valid ? STATUS.good : STATUS.serious} />
        {tls?.issuer && <Row k="Issued by" v={tls.issuer} />}
        {tls?.expiresInDays !== undefined && <Row k="Certificate expires" v={`in ${tls.expiresInDays} days (${tls.validDays}-day cert)`} />}
        {data.connection.securityHeaders && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            {Object.entries(data.connection.securityHeaders).map(([h, ok]) => <Tag key={h} color={ok ? STATUS.good : TRACK}>{h} {ok ? "✓" : "✗"}</Tag>)}
          </div>
        )}
        {data.connection.redirects.length > 1 && (
          <ol style={{ margin: "12px 0 0", paddingLeft: 18, fontSize: 11, lineHeight: 1.6, wordBreak: "break-all" }}>
            {data.connection.redirects.map((h, i) => <li key={i}><span style={{ color: TEXT_2 }}>{h.status}</span> {h.url}</li>)}
          </ol>
        )}
      </Panel>

      <Panel title="DOMAIN">
        <Row k="Registered domain" v={data.domainInfo.registrable || "—"} />
        <Row k="Official brand domain" v={data.domainInfo.official ? "Yes (reviewed list)" : "No / not in reference"} tone={data.domainInfo.official ? STATUS.good : TEXT} />
        {rd.status === "ok" ? (
          <>
            {rd.ageDays !== undefined && <Row k="Age" v={rd.ageDays < 365 ? `${rd.ageDays} days` : `${(rd.ageDays / 365).toFixed(1)} years`} tone={rd.ageDays < 180 ? STATUS.serious : TEXT} />}
            {rd.created && <Row k="Created" v={rd.created.slice(0, 10)} />}
            {rd.expires && <Row k="Expires" v={rd.expires.slice(0, 10)} />}
            {rd.registrar && <Row k="Registrar" v={rd.registrar} />}
          </>
        ) : (
          <Row k="Registration (RDAP)" v={`unavailable (${rd.reason ?? rd.status})`} tone={TEXT_2} />
        )}
      </Panel>

      {pg && (
        <>
          <Panel title="PAGE CONTENT">
            <Row k="Title" v={pg.title || "—"} />
            <Row k="Visible words" v={pg.wordCount} />
            {!!pg.brandsMentioned?.length && <Row k="Brands mentioned" v={pg.brandsMentioned.join(", ")} />}
            <div style={{ marginTop: 12, fontSize: 11, color: TEXT_2 }}>Links on the page</div>
            {linkTotal ? (
              <>
                <div role="img" aria-label={linkParts.map((p) => `${p.name} ${p.value}`).join(", ")} style={{ display: "flex", gap: 2, height: 8, marginTop: 6 }}>
                  {linkParts.filter((p) => p.value > 0).map((p) => (
                    <div key={p.name} title={`${p.name}: ${p.value}`} style={{ flex: p.value, background: p.color, borderRadius: 999 }} />
                  ))}
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8 }}>
                  {linkParts.map((p) => <Tag key={p.name} color={p.color}>{p.name} {p.value}</Tag>)}
                </div>
              </>
            ) : (
              <p style={{ fontSize: 12, color: TEXT_2, margin: "4px 0 0" }}>No links found.</p>
            )}
          </Panel>

          <Panel title="DATA THE PAGE ASKS FOR">
            {Object.keys(pg.fieldKinds).length ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                {Object.entries(pg.fieldKinds).map(([k, n]) => (
                  <Tag key={k} color={["password", "card", "otp", "identity"].includes(k) ? STATUS.serious : TEXT_2}>{k.toUpperCase()} ×{n}</Tag>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: 12, color: TEXT_2 }}>No input fields for personal data were found.</p>
            )}
            {pg.forms.map((f, i) => {
              let host = f.action;
              try { host = new URL(f.action).host; } catch { /* keep raw */ }
              return <Row key={i} k={`Form ${i + 1} (${f.method.toUpperCase()}, ${f.fieldCount} fields)`} v={`${f.actionExternal ? "→ other site: " : "→ "}${host}${f.actionInsecure ? " (HTTP!)" : ""}`}
                          tone={f.actionExternal || f.actionInsecure ? STATUS.serious : TEXT} />;
            })}
            <Row k="Scripts" v={`${pg.scripts.external} external · ${pg.scripts.inline} inline`} />
            <Row k="Frames" v={`${pg.iframes.total}${pg.iframes.hidden ? ` (${pg.iframes.hidden} hidden)` : ""}`} tone={pg.iframes.hidden ? STATUS.warning : TEXT} />
            {!!Object.keys(pg.obfuscation).length && <Row k="Obfuscation" v={Object.entries(pg.obfuscation).map(([k, v]) => `${k}×${v}`).join(", ")} tone={STATUS.warning} />}
          </Panel>

          <Panel title="SCAM-PATTERN WORDING" wide>
            {!pg.keywordHits.length ? (
              <p style={{ fontSize: 12, color: TEXT_2 }}>No scam-pattern wording found in the visible text.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {pg.keywordHits.map((h) => {
                  const sev: Sev = h.severity >= 0.75 ? "high" : h.severity >= 0.5 ? "medium" : "low";
                  return (
                    <div key={h.indicator} title={`Matched: ${h.terms.join(", ")}`}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 4 }}>
                        <span>{h.indicator.replace(/_/g, " ")}</span>
                        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: TEXT_2 }}>×{h.count} · {SEV[sev].label}</span>
                      </div>
                      <Bar pct={(h.count / kwMax) * 100} color={SEV[sev].color} h={6} />
                      <p style={{ fontSize: 11, color: TEXT_2, margin: "4px 0 0", fontStyle: "italic" }}>&ldquo;{h.excerpt}&rdquo;</p>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </>
      )}

      {!!data.limitations.length && (
        <Panel title="INSPECTION LIMITATIONS" wide>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, lineHeight: 1.6, color: "#cfcfcf" }}>
            {data.limitations.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
          {data.disclaimer && <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 8 }}>{data.disclaimer}</p>}
        </Panel>
      )}
    </div>
  );
}
