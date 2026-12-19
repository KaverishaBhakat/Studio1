import React, { useEffect, useRef, useState } from "react";
import { GrainBackground, Logo, SectionLabel, SplitActionButton } from "@noxis/ui";
import { openExtensionPage, openUrl, sendBgMessage } from "../shared/client";
import { DeepScanReport, DeepSignal, ExtensionState, SignalSeverity } from "../shared/types";

/* ------------------------------------------------------------------ palette (dark surface) */
// Status colours always ship with a text label, never colour alone.
const STATUS = { good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#dc3c3d" };
const SERIES = ["#338ced", "#e76624", "#00a888"]; // validated categorical slots 1-3 (dark)
const SURFACE = "#191919";
const TRACK = "#2c2c2c";
const TEXT = "#efefef";
const TEXT_2 = "#9c9c9c";

const VERDICT_META: Record<string, { label: string; color: string }> = {
  dangerous: { label: "DANGEROUS", color: STATUS.critical },
  suspicious: { label: "SUSPICIOUS", color: STATUS.serious },
  caution: { label: "CAUTION", color: STATUS.warning },
  likely_safe: { label: "LIKELY SAFE", color: STATUS.good },
  unknown: { label: "UNVERIFIED", color: TEXT_2 },
};
const SEV_META: Record<SignalSeverity, { label: string; color: string }> = {
  critical: { label: "CRITICAL", color: STATUS.critical },
  high: { label: "HIGH", color: STATUS.serious },
  medium: { label: "MEDIUM", color: STATUS.warning },
  low: { label: "LOW", color: "#c9c9c9" },
  info: { label: "INFO", color: TEXT_2 },
};

function riskColor(risk: number | null): string {
  if (risk === null) return TEXT_2;
  if (risk >= 80) return STATUS.critical;
  if (risk >= 55) return STATUS.serious;
  if (risk >= 30) return STATUS.warning;
  return STATUS.good;
}
function riskWord(risk: number | null): string {
  if (risk === null) return "no data";
  if (risk >= 80) return "severe";
  if (risk >= 55) return "high";
  if (risk >= 30) return "elevated";
  if (risk > 0) return "low";
  return "none found";
}

/* ------------------------------------------------------------------ small building blocks */

function Panel({ title, children, span = 1 }: { title: string; children: React.ReactNode; span?: 1 | 2 }) {
  return (
    <section
      style={{
        gridColumn: span === 2 ? "1 / -1" : undefined,
        background: SURFACE,
        border: "1px solid var(--border-dark)",
        borderRadius: 10,
        padding: 16,
        color: TEXT,
        minWidth: 0,
      }}
    >
      <h2 style={{ fontFamily: "var(--mono)", fontSize: 10.5, letterSpacing: "0.12em", color: TEXT_2, margin: "0 0 12px", fontWeight: 600 }}>{title}</h2>
      {children}
    </section>
  );
}

function Row({ k, v, tone }: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", borderBottom: "1px solid #222", fontSize: 12 }}>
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

/** Semicircle meter for the safety score. */
function SafetyGauge({ score, verdict }: { score: number | null; verdict: string }) {
  const meta = VERDICT_META[verdict] ?? VERDICT_META.unknown;
  const r = 70;
  const cx = 90;
  const cy = 86;
  const arc = (p: number) => {
    const a = Math.PI * (1 - p);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };
  const [x0, y0] = arc(0);
  const [x1, y1] = arc(1);
  const p = score === null ? 0 : Math.max(0.001, Math.min(1, score / 100));
  const [xp, yp] = arc(p);
  return (
    <svg viewBox="0 0 180 104" width="100%" style={{ maxWidth: 260 }} role="img" aria-label={`Safety score ${score ?? "unavailable"} out of 100, ${meta.label}`}>
      <title>{`Safety score: ${score ?? "unavailable"} / 100`}</title>
      <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`} fill="none" stroke={TRACK} strokeWidth={12} strokeLinecap="round" />
      {score !== null && <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${xp} ${yp}`} fill="none" stroke={meta.color} strokeWidth={12} strokeLinecap="round" />}
      <text x={cx} y={cy - 14} textAnchor="middle" fill={TEXT} style={{ font: "700 34px var(--mono)" }}>{score ?? "—"}</text>
      <text x={cx} y={cy + 6} textAnchor="middle" fill={TEXT_2} style={{ font: "500 9.5px var(--mono)", letterSpacing: "0.1em" }}>SAFETY / 100</text>
    </svg>
  );
}

/** Horizontal risk bars per category (one measure, so no legend; each bar labelled). */
function CategoryBars({ cats }: { cats: DeepScanReport["categories"] }) {
  return (
    <div role="table" aria-label="Risk by category" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {cats.map((c) => (
        <div key={c.id} role="row" title={`${c.label}: ${c.risk === null ? "not available" : `${c.risk}/100 risk`} · ${c.signals} warning signal(s)`}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 4 }}>
            <span role="cell">{c.label}</span>
            <span role="cell" style={{ color: TEXT_2, fontFamily: "var(--mono)", fontSize: 10.5 }}>
              {c.risk === null ? "NO DATA" : `${c.risk} · ${riskWord(c.risk).toUpperCase()}`}
            </span>
          </div>
          <div style={{ height: 8, background: TRACK, borderRadius: 4, overflow: "hidden" }}>
            {c.risk !== null && c.risk > 0 && <div style={{ width: `${Math.max(2, c.risk)}%`, height: "100%", background: riskColor(c.risk), borderRadius: 4 }} />}
            {c.risk === null && (
              <div style={{ height: "100%", backgroundImage: `repeating-linear-gradient(45deg, #3a3a3a 0 3px, transparent 3px 7px)` }} />
            )}
          </div>
        </div>
      ))}
      <p style={{ fontSize: 10.5, color: TEXT_2, margin: 0 }}>Bar length = risk found in that area (0–100). Hatched = check unavailable, not counted as safe.</p>
    </div>
  );
}

/** One whole split into parts, with legend and counts. */
function SegmentedBar({ parts, label }: { parts: { name: string; value: number; color: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return <p style={{ fontSize: 12, color: TEXT_2 }}>No {label.toLowerCase()} found.</p>;
  return (
    <div>
      <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.value}`).join(", ")}`} style={{ display: "flex", gap: 2, height: 8 }}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.name} title={`${p.name}: ${p.value} (${Math.round((p.value / total) * 100)}%)`} style={{ flex: p.value, background: p.color, borderRadius: 999 }} />
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8 }}>
        {parts.map((p) => (
          <Tag key={p.name} color={p.color}>
            {p.name} {p.value}
          </Tag>
        ))}
      </div>
    </div>
  );
}

function KeywordBars({ hits }: { hits: NonNullable<DeepScanReport["page"]>["keywordHits"] }) {
  if (!hits.length) return <p style={{ fontSize: 12, color: TEXT_2 }}>No scam-pattern wording found in the visible text.</p>;
  const max = Math.max(...hits.map((h) => h.count));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {hits.map((h) => {
        const sev = h.severity >= 0.75 ? "high" : h.severity >= 0.5 ? "medium" : "low";
        return (
          <div key={h.indicator} title={`Matched: ${h.terms.join(", ")}`}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 4, gap: 8 }}>
              <span>{h.indicator.replace(/_/g, " ")}</span>
              <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: TEXT_2 }}>×{h.count} · {sev.toUpperCase()}</span>
            </div>
            <div style={{ height: 6, background: TRACK, borderRadius: 4 }}>
              <div style={{ width: `${(h.count / max) * 100}%`, height: "100%", borderRadius: 4, background: SEV_META[sev as SignalSeverity].color }} />
            </div>
            <p style={{ fontSize: 11, color: TEXT_2, margin: "4px 0 0", fontStyle: "italic" }}>&ldquo;{h.excerpt}&rdquo;</p>
          </div>
        );
      })}
    </div>
  );
}

function SignalList({ signals }: { signals: DeepSignal[] }) {
  if (!signals.length) return <p style={{ fontSize: 12, color: TEXT_2 }}>No signals.</p>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      {signals.map((s, i) => {
        const m = s.positive ? { label: "GOOD", color: STATUS.good } : SEV_META[s.severity];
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

/* ------------------------------------------------------------------ website report */

function WebsiteReport({ r }: { r: DeepScanReport }) {
  const vm = VERDICT_META[r.verdict] ?? VERDICT_META.unknown;
  const warnings = r.signals.filter((s) => !s.positive && s.severity !== "info");
  const goods = r.signals.filter((s) => s.positive || s.severity === "info");
  const tls = r.connection.tls;
  const rd = r.domainInfo.rdap;
  const pg = r.page;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 420px), 1fr))", gap: 12 }}>
      {/* Verdict */}
      <section
        style={{ gridColumn: "1 / -1", background: SURFACE, border: `1px solid ${vm.color}`, borderRadius: 10, padding: 18, color: TEXT,
                 display: "grid", gridTemplateColumns: "minmax(180px, 260px) 1fr", gap: 20, alignItems: "center" }}
      >
        <SafetyGauge score={r.safetyScore} verdict={r.verdict} />
        <div style={{ minWidth: 0 }}>
          <Tag color={vm.color} testId="deep-verdict">{vm.label}</Tag>
          <p data-testid="deep-verdict-text" style={{ fontSize: 20, fontWeight: 700, margin: "8px 0 4px", lineHeight: 1.25 }}>{r.verdictText}</p>
          <p style={{ fontSize: 12.5, color: TEXT_2, margin: 0, wordBreak: "break-all" }}>
            {r.hostUnicode || r.domain}
            {r.finalUrl && r.finalUrl !== r.url ? ` → ${r.finalUrl}` : ""}
          </p>
          {r.ai.status === "ok" && r.ai.summary && <p style={{ fontSize: 13, margin: "10px 0 0", lineHeight: 1.55 }}>{r.ai.summary}</p>}
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
            {(Object.entries(r.evidenceCoverage) as [string, boolean][]).map(([k, ok]) => (
              <Tag key={k} color={ok ? STATUS.good : TEXT_2}>
                {k.toUpperCase()} {ok ? "CHECKED" : "UNAVAILABLE"}
              </Tag>
            ))}
          </div>
          <p style={{ fontSize: 10.5, color: TEXT_2, margin: "10px 0 0" }}>
            Risk {r.riskScore}/100 · {warnings.length} warning signal(s) · scanned in {((r.timings.totalMs ?? 0) / 1000).toFixed(1)}s{r.cached ? " · cached result" : ""}. Your browser did not open this site.
          </p>
        </div>
      </section>

      <Panel title="RISK BY CATEGORY">
        <CategoryBars cats={r.categories} />
      </Panel>

      <Panel title={`AI ASSESSMENT · GEMINI`}>
        {r.ai.status === "ok" ? (
          <div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <Tag color={VERDICT_META[r.ai.verdict === "insufficient_evidence" ? "unknown" : r.ai.verdict ?? "unknown"]?.color ?? TEXT_2}>
                {(r.ai.verdict ?? "").replace(/_/g, " ").toUpperCase()}
              </Tag>
              <span style={{ fontSize: 11, color: TEXT_2 }}>confidence {Math.round((r.ai.confidence ?? 0) * 100)}%</span>
            </div>
            <div style={{ height: 6, background: TRACK, borderRadius: 4, margin: "8px 0 10px" }}>
              <div style={{ width: `${Math.round((r.ai.confidence ?? 0) * 100)}%`, height: "100%", background: SERIES[0], borderRadius: 4 }} />
            </div>
            <Row k="Site type" v={r.ai.siteType} />
            <Row k="What it wants" v={r.ai.purpose} />
            {r.ai.impersonatedBrand && <Row k="Imitates" v={r.ai.impersonatedBrand} tone={STATUS.serious} />}
            <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
              {(r.ai.reasons ?? []).map((x, i) => (
                <li key={i} style={{ fontSize: 11.5 }}>
                  <strong>{x.title}</strong> <span style={{ color: TEXT_2 }}>({x.severity})</span>
                  <div style={{ color: "#cfcfcf", lineHeight: 1.5 }}>{x.detail}</div>
                  {x.excerpt && <div style={{ color: TEXT_2, fontStyle: "italic" }}>&ldquo;{x.excerpt}&rdquo;</div>}
                </li>
              ))}
            </ul>
            {!!r.ai.advice?.length && (
              <ul style={{ margin: "10px 0 0", paddingLeft: 16, fontSize: 11.5, lineHeight: 1.6 }}>
                {r.ai.advice.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            )}
            <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 10 }}>AI opinion is advisory; it cannot make a site “dangerous” on its own. Quotes are checked against the page.</p>
          </div>
        ) : (
          <p style={{ fontSize: 12, color: STATUS.warning, lineHeight: 1.55 }}>
            AI analysis unavailable ({r.ai.reason}). The verdict uses deterministic checks only.
            {r.ai.reason?.includes("invalid") || r.ai.reason?.includes("401") || r.ai.reason?.includes("403") ? " The Gemini API key on NOXIS Core was rejected; replace GEMINI_API_KEY and restart the backend." : ""}
          </p>
        )}
      </Panel>

      <Panel title={`WARNING SIGNALS (${warnings.length})`} span={2}>
        <SignalList signals={warnings} />
        {!!goods.length && (
          <details style={{ marginTop: 12 }}>
            <summary style={{ fontSize: 11.5, color: TEXT_2, cursor: "pointer" }}>Reassuring or neutral facts ({goods.length})</summary>
            <div style={{ marginTop: 10 }}>
              <SignalList signals={goods} />
            </div>
          </details>
        )}
      </Panel>

      <Panel title="CONNECTION & CERTIFICATE">
        <Row k="Fetch" v={r.connection.status === "ok" ? `HTTP ${r.connection.httpStatus} · ${r.connection.elapsedMs} ms` : `${r.connection.status} ${r.connection.reason ?? ""}`}
             tone={r.connection.status === "ok" ? TEXT : STATUS.warning} />
        {r.connection.serverIp && <Row k="Server IP" v={r.connection.serverIp} />}
        {r.connection.server && <Row k="Server software" v={r.connection.server} />}
        <Row k="HTTPS" v={tls ? (tls.valid ? "Valid certificate" : `INVALID — ${tls.error ?? ""}`) : "Not encrypted / not checked"} tone={tls?.valid ? STATUS.good : STATUS.serious} />
        {tls?.issuer && <Row k="Issued by" v={tls.issuer} />}
        {tls?.expiresInDays !== undefined && <Row k="Certificate expires" v={`in ${tls.expiresInDays} days (${tls.validDays}-day cert)`} />}
        {tls?.protocol && <Row k="Protocol" v={tls.protocol} />}
        {r.connection.securityHeaders && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            {Object.entries(r.connection.securityHeaders).map(([h, ok]) => (
              <Tag key={h} color={ok ? STATUS.good : TRACK}>{h} {ok ? "✓" : "✗"}</Tag>
            ))}
          </div>
        )}
        {r.connection.redirects.length > 1 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11, color: TEXT_2, marginBottom: 6 }}>Redirect chain</div>
            <ol style={{ margin: 0, paddingLeft: 18, fontSize: 11, lineHeight: 1.6, wordBreak: "break-all" }}>
              {r.connection.redirects.map((h, i) => <li key={i}><span style={{ color: TEXT_2 }}>{h.status}</span> {h.url}</li>)}
            </ol>
          </div>
        )}
      </Panel>

      <Panel title="DOMAIN">
        <Row k="Registered domain" v={r.domainInfo.registrable || "—"} />
        <Row k="Official brand domain" v={r.domainInfo.official ? "Yes (reviewed list)" : "No / not in reference"} tone={r.domainInfo.official ? STATUS.good : TEXT} />
        {rd.status === "ok" ? (
          <>
            <Row k="Age" v={rd.ageDays !== undefined ? (rd.ageDays < 365 ? `${rd.ageDays} days` : `${(rd.ageDays / 365).toFixed(1)} years`) : "unknown"}
                 tone={rd.ageDays !== undefined && rd.ageDays < 180 ? STATUS.serious : TEXT} />
            {rd.created && <Row k="Created" v={rd.created.slice(0, 10)} />}
            {rd.expires && <Row k="Expires" v={`${rd.expires.slice(0, 10)}${rd.expiresInDays !== undefined ? ` (${rd.expiresInDays} days)` : ""}`} />}
            {rd.registrar && <Row k="Registrar" v={rd.registrar} />}
          </>
        ) : (
          <Row k="Registration (RDAP)" v={`unavailable (${rd.reason ?? rd.status})`} tone={TEXT_2} />
        )}
        {r.domainInfo.punycode && <Row k="Internationalised name" v="Yes — check letters carefully" tone={STATUS.warning} />}
      </Panel>

      <Panel title="THREAT INTELLIGENCE">
        <Row k="Combined verdict" v={r.reputation.verdict.replace(/_/g, " ")} tone={r.reputation.verdict === "VERIFIED_MALICIOUS" ? STATUS.critical : r.reputation.verdict === "SUSPICIOUS" ? STATUS.serious : TEXT} />
        {r.reputation.sources.map((s, i) => (
          <Row key={i} k={s.provider ?? "provider"} v={s.status === "ok" ? (s.verdict ?? "").replace(/_/g, " ") : `unavailable (${s.status})`} tone={s.status === "ok" ? TEXT : TEXT_2} />
        ))}
        {r.reputation.feedMatches.map((f, i) => (
          <Row key={`f${i}`} k="NOXIS reviewed feed" v={`${f.target} · ${f.verdict}${f.synthetic ? " (synthetic seed)" : ""}`} tone={STATUS.serious} />
        ))}
        <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 8 }}>Not being listed does not mean safe: new scam sites often appear before any list catches them.</p>
      </Panel>

      {pg && (
        <>
          <Panel title="PAGE CONTENT">
            <Row k="Title" v={pg.title || "—"} />
            {pg.siteName && <Row k="Site name" v={pg.siteName} />}
            <Row k="Visible words" v={pg.wordCount} />
            {!!pg.brandsMentioned.length && <Row k="Brands mentioned" v={pg.brandsMentioned.join(", ")} />}
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 11, color: TEXT_2, marginBottom: 6 }}>Links on the page</div>
              <SegmentedBar
                label="Links"
                parts={[
                  { name: "Same site", value: pg.links.internal, color: SERIES[0] },
                  { name: "Other sites", value: pg.links.external, color: SERIES[1] },
                  { name: "Dead (#/js)", value: pg.links.empty + pg.links.javascript, color: SERIES[2] },
                ]}
              />
            </div>
            {pg.textPreview && <p style={{ fontSize: 11, color: TEXT_2, marginTop: 12, lineHeight: 1.5, maxHeight: 90, overflow: "hidden" }}>{pg.textPreview}…</p>}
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
            {pg.forms.map((f, i) => (
              <Row key={i} k={`Form ${i + 1} (${f.method.toUpperCase()}, ${f.fieldCount} fields)`}
                   v={`${f.actionExternal ? "→ other site: " : "→ "}${(() => { try { return new URL(f.action).host; } catch { return f.action; } })()}${f.actionInsecure ? " (HTTP!)" : ""}`}
                   tone={f.actionExternal || f.actionInsecure ? STATUS.serious : TEXT} />
            ))}
            <div style={{ marginTop: 10 }}>
              <Row k="Scripts" v={`${pg.scripts.external} external · ${pg.scripts.inline} inline`} />
              {!!pg.scripts.thirdPartyDomains.length && <Row k="Script sources" v={pg.scripts.thirdPartyDomains.slice(0, 5).join(", ")} />}
              <Row k="Frames" v={`${pg.iframes.total}${pg.iframes.hidden ? ` (${pg.iframes.hidden} hidden)` : ""}`} tone={pg.iframes.hidden ? STATUS.warning : TEXT} />
              {!!Object.keys(pg.obfuscation).length && <Row k="Obfuscation" v={Object.entries(pg.obfuscation).map(([k, v]) => `${k}×${v}`).join(", ")} tone={STATUS.warning} />}
            </div>
          </Panel>

          <Panel title="SCAM-PATTERN WORDING" span={2}>
            <KeywordBars hits={pg.keywordHits} />
          </Panel>
        </>
      )}

      {!!r.limitations.length && (
        <Panel title="LIMITATIONS" span={2}>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, lineHeight: 1.6, color: "#cfcfcf" }}>
            {r.limitations.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
          <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 8 }}>{r.disclaimer}</p>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ text / message report */

type ScanReport = {
  status: string;
  report: null | {
    risk?: { score?: number | null; band?: string; coverage?: number };
    classification?: { summary?: string; explanation?: string; label?: string };
    findings?: { agent: string; indicatorType?: string; excerpt?: string | null; explanation?: string; severity?: number }[];
    recommendedActions?: (string | { text?: string; action?: string; title?: string })[];
    limitations?: string[];
  };
};

const BAND_COLOR: Record<string, string> = { LOW: STATUS.good, MODERATE: STATUS.warning, HIGH: STATUS.serious, CRITICAL: STATUS.critical };

function TextReport({ data, scanId, dashboardUrl }: { data: ScanReport; scanId: string; dashboardUrl: string }) {
  const rep = data.report;
  const risk = rep?.risk;
  const band = risk?.band ?? "UNKNOWN";
  const score = typeof risk?.score === "number" ? risk.score : null;
  const color = BAND_COLOR[band] ?? TEXT_2;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 420px), 1fr))", gap: 12 }}>
      <section style={{ gridColumn: "1 / -1", background: SURFACE, border: `1px solid ${color}`, borderRadius: 10, padding: 18, color: TEXT,
                        display: "grid", gridTemplateColumns: "minmax(180px, 260px) 1fr", gap: 20, alignItems: "center" }}>
        <SafetyGauge score={score === null ? null : 100 - score} verdict={band === "CRITICAL" ? "dangerous" : band === "HIGH" ? "suspicious" : band === "MODERATE" ? "caution" : band === "LOW" ? "likely_safe" : "unknown"} />
        <div>
          <Tag color={color} testId="text-risk-band">{band} RISK{score !== null ? ` · ${score}/100` : ""}</Tag>
          {rep?.classification?.summary && <p style={{ fontSize: 17, fontWeight: 700, margin: "8px 0 4px" }}>{rep.classification.summary}</p>}
          {rep?.classification?.explanation && <p style={{ fontSize: 12.5, color: "#cfcfcf", margin: 0, lineHeight: 1.55 }}>{rep.classification.explanation}</p>}
          {risk?.coverage !== undefined && <p style={{ fontSize: 10.5, color: TEXT_2, marginTop: 8 }}>Evidence coverage {Math.round(risk.coverage * 100)}% · status {data.status}</p>}
          <button type="button" className="fx-btn-sec" style={{ marginTop: 10 }} onClick={() => openUrl(`${dashboardUrl}/reports/${encodeURIComponent(scanId)}`)}>
            Open full trust report
          </button>
        </div>
      </section>
      <Panel title={`EVIDENCE (${rep?.findings?.length ?? 0})`} span={2}>
        {!rep?.findings?.length ? (
          <p style={{ fontSize: 12, color: TEXT_2 }}>No indicators were found in the text.</p>
        ) : (
          <SignalList
            signals={rep.findings.slice(0, 14).map((f) => ({
              category: f.agent,
              severity: (f.severity ?? 0) >= 0.8 ? "critical" : (f.severity ?? 0) >= 0.55 ? "high" : (f.severity ?? 0) >= 0.3 ? "medium" : (f.severity ?? 0) > 0 ? "low" : "info",
              title: `${f.agent.replace(/_/g, " ")} · ${(f.indicatorType ?? "").replace(/_/g, " ")}`,
              detail: f.explanation ?? "",
              evidence: f.excerpt ?? undefined,
            }))}
          />
        )}
      </Panel>
      {!!rep?.recommendedActions?.length && (
        <Panel title="WHAT TO DO">
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.6 }}>
            {rep.recommendedActions.map((a, i) => <li key={i}>{typeof a === "string" ? a : a.text ?? a.action ?? a.title}</li>)}
          </ul>
        </Panel>
      )}
      {!!rep?.limitations?.length && (
        <Panel title="LIMITATIONS">
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, lineHeight: 1.6, color: "#cfcfcf" }}>
            {rep.limitations.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ page */

const SCAN_STEPS = ["Resolving domain safely", "Fetching page on NOXIS Core", "Checking certificate & redirects", "Reading content & forms", "Threat intelligence & domain age", "AI assessment"];
const FINAL = new Set(["completed", "partial", "failed"]);

export function ScannerApp() {
  const [mode, setMode] = useState<"website" | "text">("website");
  const [urlInput, setUrlInput] = useState("");
  const [textInput, setTextInput] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [report, setReport] = useState<DeepScanReport | null>(null);
  const [textScan, setTextScan] = useState<{ scanId: string; data: ScanReport } | null>(null);
  const [state, setState] = useState<ExtensionState | null>(null);
  const [error, setError] = useState("");
  const autoRan = useRef(false);

  const connected = Boolean(state?.account.connected);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = params.get("url") ?? "";
    if (initial) setUrlInput(initial);
    void sendBgMessage<ExtensionState>("GET_STATE")
      .then((s) => {
        setState(s);
        if (initial && params.get("auto") === "1" && s.account.connected && !autoRan.current) {
          autoRan.current = true;
          void runDeepScan(initial);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading || mode !== "website") return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(SCAN_STEPS.length - 1, s + 1)), 2200);
    return () => clearInterval(t);
  }, [loading, mode]);

  async function runDeepScan(raw: string, fresh = false) {
    const trimmed = raw.trim();
    try {
      const u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    } catch {
      setError("Enter a valid website address, e.g. example.com or https://example.com/login");
      return;
    }
    setLoading(true);
    setError("");
    setReport(null);
    try {
      setReport(await sendBgMessage<DeepScanReport>("DEEP_SCAN_URL", { url: trimmed, fresh }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function runTextScan() {
    const text = textInput.trim();
    if (text.length < 10) {
      setError("Paste the full message (at least a sentence) so NOXIS has something to analyse.");
      return;
    }
    setLoading(true);
    setError("");
    setTextScan(null);
    try {
      const created = await sendBgMessage<{ scanId: string }>("CREATE_INVESTIGATION", { inputType: "text", text, open: false, externalAi: useAi });
      const started = Date.now();
      let data: ScanReport = { status: "queued", report: null };
      setTextScan({ scanId: created.scanId, data });
      while (Date.now() - started < 150_000) {
        await new Promise((r) => setTimeout(r, 2000));
        data = await sendBgMessage<ScanReport>("GET_SCAN_REPORT", { scanId: created.scanId });
        setTextScan({ scanId: created.scanId, data });
        if (FINAL.has(data.status) && data.report) break;
        if (data.status === "failed") break;
      }
      if (!FINAL.has(data.status)) setError("The analysis is taking longer than expected. Open the full report to follow it.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const tabBtn = (id: "website" | "text", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === id}
      onClick={() => { setMode(id); setError(""); }}
      style={{
        padding: "8px 14px", borderRadius: 999, border: "1px solid var(--border-dark)", cursor: "pointer",
        background: mode === id ? TEXT : "transparent", color: mode === id ? "#111" : TEXT, fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.08em",
      }}
    >
      {label}
    </button>
  );

  const isBlocked = Boolean(report?.domain && state?.blocklist.includes(report.domain));

  return (
    <div className="fx-page" style={{ position: "relative" }}>
      <GrainBackground showHalo={false} showParticles={false} />
      <header className="fx-header">
        <div className="fx-brand">
          <Logo className="fx-brand__logo" />
          <span className="fx-brand__name">NOXIS SHIELD</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="fx-icon-btn" onClick={() => openExtensionPage("history.html")}>History</button>
          <button type="button" className="fx-icon-btn" onClick={() => openExtensionPage("settings.html")}>Settings</button>
        </div>
      </header>

      <main className="fx-container" style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 1040 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <SectionLabel index="02" title="SITE SCANNER" tone="dark" />
          <h1 style={{ fontSize: 26, margin: 0, color: TEXT }}>Check a website before you open it.</h1>
          <p style={{ fontSize: 12.5, color: TEXT_2, margin: 0, maxWidth: 680, lineHeight: 1.55 }}>
            NOXIS Core fetches the page on the server, never in your browser, and runs nothing on it. It checks the certificate, redirects, domain age,
            threat lists, forms that collect passwords, OTPs or card numbers, and scam wording, then asks Google Gemini for an assessment.
          </p>
        </div>

        <div role="tablist" style={{ display: "flex", gap: 8 }}>
          {tabBtn("website", "WEBSITE")}
          {tabBtn("text", "MESSAGE / TEXT")}
        </div>

        {!connected && state && (
          <div role="alert" style={{ border: `1px solid ${STATUS.warning}`, borderRadius: 10, padding: 12, fontSize: 12, color: TEXT }}>
            Connect NOXIS Shield to your account first (popup → Connect Account). The scanner runs on NOXIS Core and needs a signed-in session.
          </div>
        )}

        <form
          onSubmit={(e) => { e.preventDefault(); void (mode === "website" ? runDeepScan(urlInput) : runTextScan()); }}
          style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, borderRadius: 10, border: "1px solid var(--border-dark)", background: "var(--surface-dark)" }}
        >
          {mode === "website" ? (
            <input type="text" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="example.com or https://site.example/login"
                   aria-label="Website address" className="fx-input" autoFocus />
          ) : (
            <>
              <textarea value={textInput} onChange={(e) => setTextInput(e.target.value)} rows={6} maxLength={20000}
                        placeholder="Paste an SMS, WhatsApp message, email or job offer…" aria-label="Message text" className="fx-input" style={{ resize: "vertical", fontFamily: "inherit" }} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11.5, color: TEXT_2 }}>
                <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
                Use Google Gemini (personal data such as phone numbers, OTPs and account numbers is redacted first)
              </label>
            </>
          )}
          {error && <p role="alert" style={{ fontSize: 12, color: STATUS.serious, margin: 0 }}>{error}</p>}
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <SplitActionButton type="submit" label={loading ? "Analysing…" : mode === "website" ? "Deep scan website" : "Analyse message"} variant="dark" iconTone="orange" disabled={loading || !connected} />
            {report && mode === "website" && !loading && (
              <button type="button" className="fx-btn-sec" onClick={() => void runDeepScan(urlInput, true)}>Re-scan (skip cache)</button>
            )}
            {loading && mode === "website" && (
              <span aria-live="polite" style={{ fontFamily: "var(--mono)", fontSize: 11, color: TEXT_2 }}>{SCAN_STEPS[step]}…</span>
            )}
            {loading && mode === "text" && textScan && (
              <span aria-live="polite" style={{ fontFamily: "var(--mono)", fontSize: 11, color: TEXT_2 }}>Investigation {textScan.data.status}…</span>
            )}
          </div>
        </form>

        {mode === "website" && report && (
          <>
            <WebsiteReport r={report} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="fx-btn-sec" disabled={isBlocked} onClick={async () => {
                try { setState(await sendBgMessage<ExtensionState>("BLOCK_DOMAIN", { domain: report.domain })); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
              }}>
                {isBlocked ? `${report.domain} is blocked` : `Block ${report.domain}`}
              </button>
              <button type="button" className="fx-btn-sec" onClick={() => void sendBgMessage("CREATE_INVESTIGATION", { inputType: "url", text: report.url }).catch((err) => setError(String(err)))}>
                Open full investigation in dashboard
              </button>
            </div>
          </>
        )}
        {mode === "text" && textScan?.data.report && state && (
          <TextReport data={textScan.data} scanId={textScan.scanId} dashboardUrl={state.settings.dashboardUrl} />
        )}
      </main>
    </div>
  );
}
