"use client";

/**
 * NOXIS Web → NOXIS Core (FastAPI) client.
 * Source of truth: backend/ai/app/api/*.py and backend/API_REFERENCE.md.
 * Every /v1 call carries the Convex Auth access token; on 401 the token is
 * refreshed once and the call retried. Errors are normalized into ApiError.
 */
import { getAccessToken } from "./auth";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(message: string, status: number, code = "API_ERROR", details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type ReqOpts = Omit<RequestInit, "body"> & {
  json?: unknown;
  form?: FormData;
  auth?: boolean;
  timeoutMs?: number;
  raw?: boolean;
};

const FRIENDLY: Record<string, string> = {
  UNAUTHENTICATED: "Your session has ended. Sign in again.",
  TOKEN_EXPIRED: "Your session has ended. Sign in again.",
  INVALID_TOKEN: "Your session is invalid. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a moment and retry.",
  BACKLOG_FULL: "NOXIS Core is busy. Retry in a few seconds.",
  NOT_FOUND: "Not found, or you do not have access to it.",
  NETWORK_ERROR: "NOXIS Core is unreachable. Check that the backend is running.",
  TIMEOUT: "The request timed out.",
};

async function request<T>(path: string, opts: ReqOpts = {}, retried = false): Promise<T> {
  const { json, form, auth = true, timeoutMs = 15_000, raw, headers, signal, ...rest } = opts;
  const h: Record<string, string> = { ...(headers as Record<string, string> | undefined) };
  if (json !== undefined) h["Content-Type"] = "application/json";
  if (auth) {
    const token = await getAccessToken(retried);
    if (!token) throw new ApiError(FRIENDLY.UNAUTHENTICATED, 401, "UNAUTHENTICATED");
    h.Authorization = `Bearer ${token}`;
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: h,
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      signal: combined,
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
      if (signal?.aborted) throw err;
      throw new ApiError(FRIENDLY.TIMEOUT, 408, "TIMEOUT");
    }
    throw new ApiError(FRIENDLY.NETWORK_ERROR, 0, "NETWORK_ERROR");
  }

  if (res.status === 401 && auth && !retried) return request<T>(path, opts, true);

  if (!res.ok) {
    let code = "HTTP_ERROR";
    let msg = `Request failed (${res.status})`;
    let details: Record<string, unknown> | undefined;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } };
      code = body.error?.code ?? code;
      msg = FRIENDLY[code] ?? body.error?.message ?? msg;
      details = body.error?.details;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(msg, res.status, code, details);
  }
  if (raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---------------------------------------------------------------- types

export type ScanStatus = "queued" | "running" | "completed" | "partial" | "failed";
export type InputType =
  | "text" | "sms" | "whatsapp" | "email" | "url" | "screenshot" | "qr"
  | "job_offer" | "recruitment" | "financial_request" | "phishing";

export interface Consent {
  externalAi: boolean;
  externalImage: boolean;
  reputationLookup: boolean;
}

export interface ScanSummary {
  scanId: string;
  status: ScanStatus;
  inputType: InputType;
  redactedInput?: string;
  language?: string;
  attempt?: number;
  createdAt?: number;
  completedAt?: number;
  riskBand?: string;
  riskScore?: number | null;
  error?: string;
  [k: string]: unknown;
}

export interface ScanEvent {
  seq: number;
  type: string;
  eventKey?: string;
  data?: Record<string, unknown>;
  createdAt?: number;
}

export interface ScanFinding {
  findingId: string;
  agent: string;
  indicatorType?: string;
  evidenceGroup?: string;
  severity: number | string;
  excerpt?: string | null;
  sourceRef?: string | null;
  verification?: string;
  origin?: string;
  explanation?: string;
}

export interface RiskContribution {
  group: string;
  contribution: number;
  weight?: number;
  coverage?: number;
  countedFindingIds?: string[];
  [k: string]: unknown;
}

import type { SiteInspection } from "@/components/SiteInspectionPanel";

export interface TrustReport {
  scanId: string;
  status: ScanStatus;
  language?: string;
  risk?: {
    score: number | null;
    rawScore?: number;
    band: string;
    coverage?: number;
    policyVersion?: string;
    contributions?: RiskContribution[];
    rulesApplied?: string[];
    conflicts?: unknown[];
    disclaimer?: string;
  };
  enforcement?: { action: string; reason: string };
  classification?: { category?: string; summary?: string; explanation?: string; summarySource?: string };
  findings?: (ScanFinding & { evidenceIds?: string[] })[];
  identity?: Record<string, unknown>;
  privacy?: { detectedTypes?: string[]; redactedCount?: number };
  reputation?: { verdict?: string; sources?: Array<Record<string, unknown>>; providerStatus?: string[] };
  siteInspection?: SiteInspection | null;
  relatedPatterns?: Array<{ patternKey: string; title: string; category: string; matchType: string; similarity?: number; source?: Record<string, unknown> | string }>;
  relatedCampaigns?: Array<Record<string, unknown>>;
  agents?: Array<{ agent: string; state: string; usedAi?: boolean; error?: string | null; latencyMs?: number }>;
  critic?: Record<string, unknown>;
  recommendedActions?: Array<string | { action?: string; text?: string; title?: string }>;
  incidentResponse?: Record<string, unknown>;
  limitations?: string[];
  generatedAt?: number;
}

export interface UrlCheckResult {
  requestId: string;
  verdict: "VERIFIED_MALICIOUS" | "SUSPICIOUS" | "NO_THREAT_DETECTED" | "UNKNOWN";
  enforcement: { action: "BLOCK" | "WARN" | "NONE"; reason: string };
  evidence: Array<{ evidenceId: string; kind: string; source: string; verdict?: string | null; detail: string; observedAt: number; synthetic?: boolean }>;
  normalizedUrl: string | null;
  providerStatus: string;
  latencyMs: number;
  notice: string;
}

export interface PatternMatch {
  patternKey: string;
  title: string;
  category: string;
  similarity?: number;
  matchType?: string;
  source?: Record<string, unknown> | string;
  synthetic?: boolean;
  verified?: boolean;
  excerpt?: string;
  language?: string;
}

export interface Incident {
  incidentId?: string;
  _id?: string;
  scanId?: string | null;
  scenarios: string[];
  language?: string;
  status: "open" | "resolved";
  plan: Record<string, unknown>;
  timeline?: Array<{ at: number; description: string }>;
  createdAt?: number;
  updatedAt?: number;
  [k: string]: unknown;
}

export const INCIDENT_SCENARIOS = [
  { id: "message_received", label: "Received a suspicious message" },
  { id: "link_clicked", label: "Clicked a suspicious link" },
  { id: "credentials_shared", label: "Shared a password / credentials" },
  { id: "otp_shared", label: "Shared an OTP" },
  { id: "payment_made", label: "Made a payment" },
  { id: "account_compromised", label: "Account compromised" },
  { id: "personal_info_exposed", label: "Personal information exposed" },
] as const;

const enc = encodeURIComponent;
const rid = () => `web-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

// ---------------------------------------------------------------- client

export const noxisApi = {
  health: () => request<{ status: string; time: number }>("/health", { auth: false, timeoutMs: 3000 }),
  ready: () => request<{ status: string; checks: Record<string, unknown> }>("/ready", { auth: false, timeoutMs: 5000 }),

  createScan: (
    p: { inputType: InputType; text?: string; file?: File; preferredLanguage?: "en" | "hi" | "bn"; consent: Consent },
    signal?: AbortSignal
  ) => {
    if (p.file) {
      const form = new FormData();
      form.set("file", p.file);
      form.set("inputType", p.inputType);
      if (p.text) form.set("text", p.text);
      form.set("consent", JSON.stringify(p.consent));
      if (p.preferredLanguage) form.set("preferredLanguage", p.preferredLanguage);
      return request<{ scanId: string; status: string; privacy: { detectedTypes: string[]; redactedCount: number }; qr: Record<string, unknown> | null }>(
        "/v1/scans", { method: "POST", form, timeoutMs: 30_000, signal });
    }
    return request<{ scanId: string; status: string; privacy: { detectedTypes: string[]; redactedCount: number }; qr: null }>(
      "/v1/scans",
      { method: "POST", json: { inputType: p.inputType, text: p.text ?? "", consent: p.consent, ...(p.preferredLanguage ? { preferredLanguage: p.preferredLanguage } : {}) }, signal }
    );
  },

  listScans: (cursor?: string | null, limit = 20) =>
    request<{ page: ScanSummary[]; isDone: boolean; continueCursor: string }>(
      `/v1/scans?limit=${limit}${cursor ? `&cursor=${enc(cursor)}` : ""}`
    ),
  getScan: (id: string) => request<ScanSummary>(`/v1/scans/${enc(id)}`),
  getScanFindings: (id: string) => request<ScanFinding[]>(`/v1/scans/${enc(id)}/findings`),
  getScanEvents: (id: string, after = -1) => request<ScanEvent[]>(`/v1/scans/${enc(id)}/events?after=${after}`),
  getScanReport: (id: string) => request<{ status: ScanStatus; report: TrustReport | null }>(`/v1/scans/${enc(id)}/report`),
  deleteScan: (id: string) => request<void>(`/v1/scans/${enc(id)}`, { method: "DELETE" }),

  checkUrl: (url: string) => request<UrlCheckResult>("/v1/url/check", { method: "POST", json: { url, requestId: rid() } }),
  getThreatFeed: (since = 0) =>
    request<{ version: number; expiresAt?: number; add: Array<{ indicatorId: string; target: string; scope: string; verdict: string; synthetic?: boolean; source?: string }>; revoke: Array<{ indicatorId: string }>; policyVersion?: string }>(
      `/v1/threat-feed?since=${since}`
    ),

  listCampaigns: () => request<Array<Record<string, unknown>>>("/v1/campaigns"),
  getCampaign: (id: string) => request<Record<string, unknown>>(`/v1/campaigns/${enc(id)}`),
  getCampaignGraph: (id: string) =>
    request<{ nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>>; metadata?: Record<string, unknown> }>(
      `/v1/campaigns/${enc(id)}/graph`
    ),

  searchPatterns: (text: string, opts: { category?: string; limit?: number; externalAi?: boolean } = {}) =>
    request<{ vector: PatternMatch[]; exact: PatternMatch[]; vectorStatus: string; [k: string]: unknown }>("/v1/patterns/search", {
      method: "POST",
      json: { text, ...(opts.category ? { category: opts.category } : {}), limit: opts.limit ?? 8, consent: { externalAi: opts.externalAi ?? true, externalImage: false, reputationLookup: false } },
    }),

  analyzePrivacy: (text: string) =>
    request<{ detectedTypes: string[]; redactedCount: number; entities: Array<{ type: string; start: number; end: number }>; redactedPreview: string; engine: string; limitations: string[] }>(
      "/v1/privacy/analyze", { method: "POST", json: { text } }),
  redactPrivacy: (text: string) =>
    request<{ redactedText: string; detectedTypes: string[]; redactedCount: number }>("/v1/privacy/redact", { method: "POST", json: { text } }),

  analyzeIdentity: (p: { text?: string; claimedOrganization?: string; senderEmail?: string; links?: string[] }) =>
    request<{ status: "CONSISTENT" | "MISMATCH_DETECTED" | "INSUFFICIENT_EVIDENCE"; claimedOrganizations: Array<{ organization: string; officialDomains: string[] }>; senderDomains: string[]; linkedDomains: string[]; checks: Array<Record<string, unknown>>; findings: Array<{ indicatorType?: string; explanation?: string; severity?: number }>; note: string }>(
      "/v1/identity/analyze", { method: "POST", json: { text: p.text ?? "", claimedOrganization: p.claimedOrganization || null, senderEmail: p.senderEmail || null, links: p.links ?? [] } }),

  createIncident: (p: { scanId?: string; scenarios: string[]; language?: "en" | "hi" | "bn"; timeline?: Array<{ at: number; description: string }> }) =>
    request<{ incidentId: string; plan: Record<string, unknown> }>("/v1/incidents", { method: "POST", json: p }),
  getIncident: (id: string) => request<Incident>(`/v1/incidents/${enc(id)}`),
  updateIncident: (id: string, patch: Partial<Pick<Incident, "scenarios" | "status" | "timeline">> & { language?: string; completedSteps?: string[] }) =>
    request<Incident>(`/v1/incidents/${enc(id)}`, { method: "PATCH", json: patch }),
  deleteIncident: (id: string) => request<void>(`/v1/incidents/${enc(id)}`, { method: "DELETE" }),
  exportIncident: async (id: string): Promise<Blob> => {
    const res = await request<Response>("/v1/incidents/export", { method: "POST", json: { incidentId: id }, raw: true, timeoutMs: 30_000 });
    return res.blob();
  },

  createPairingCode: (codeChallenge: string, label?: string) =>
    request<{ pairingCode: string; expiresAt: number }>("/v1/extension/pairing", { method: "POST", json: { codeChallenge, ...(label ? { label } : {}) } }),
  revokeDevice: (sessionId: string) => request<void>("/v1/extension/revoke", { method: "POST", json: { sessionId } }),

  getMemory: (cue = "") =>
    request<{ enabled: boolean; space: string; briefing: string; memories: Array<{ id: number | null; text: string; createdAt?: string | null }> }>(
      `/v1/memory${cue ? `?cue=${enc(cue)}` : ""}`),
  correctMemory: (memoryId: number, text: string) =>
    request<{ ok: boolean; reason?: string; requestId?: string | null }>("/v1/memory/correct", { method: "POST", json: { memoryId, text } }),
  forgetMemory: () =>
    request<{ ok: boolean; space?: string; reason?: string; requestId?: string | null }>("/v1/memory", { method: "DELETE" }),
};

export function errorMessage(err: unknown, fallback = "Something went wrong."): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}
