export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "API_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string; timeoutMs?: number } = {}
): Promise<T> {
  const { token, timeoutMs = 10000, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      signal: options.signal ?? controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers ?? {}),
      },
    });

    if (!res.ok) {
      let code = "HTTP_ERROR";
      let msg = `Request failed (${res.status})`;
      try {
        const body = (await res.json()) as {
          error?: { code?: string; message?: string };
          detail?: string;
        };
        code = body.error?.code ?? code;
        msg = body.error?.message ?? body.detail ?? msg;
      } catch {
        // Ignore non-JSON error body
      }
      throw new ApiError(msg, res.status, code);
    }

    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("Request timed out", 408, "TIMEOUT");
    }
    throw new ApiError(
      err instanceof Error ? err.message : "Backend unavailable",
      0,
      "NETWORK_ERROR"
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface ScanSummary {
  scanId: string;
  status: string;
  inputType: string;
  redactedInput?: string;
  language?: string;
  createdAt?: number;
  risk?: { score: number | null; band: string; coverage?: number };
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
  severity: string;
  excerpt: string;
  sourceRef?: string;
  verification?: string;
  explanation?: string;
}

export const noxisApi = {
  health: () => request<{ status: string }>("/health", { timeoutMs: 3000 }),
  ready: () => request<{ status: string }>("/ready", { timeoutMs: 3000 }),

  createScan: (
    payload: {
      inputType: string;
      text?: string;
      imageBase64?: string;
      language?: string;
      consent?: {
        externalAi: boolean;
        externalImage: boolean;
        reputationLookup: boolean;
      };
    },
    token?: string
  ) =>
    request<{ scanId: string; status: string }>("/v1/scans", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    }),

  listScans: (token?: string) =>
    request<{ page: ScanSummary[]; isDone: boolean }>("/v1/scans", { token }),

  getScan: (scanId: string, token?: string) =>
    request<ScanSummary>(`/v1/scans/${encodeURIComponent(scanId)}`, { token }),

  getScanFindings: (scanId: string, token?: string) =>
    request<{ findings: ScanFinding[] }>(
      `/v1/scans/${encodeURIComponent(scanId)}/findings`,
      { token }
    ),

  getScanEvents: (scanId: string, after = 0, token?: string) =>
    request<{ events: ScanEvent[] }>(
      `/v1/scans/${encodeURIComponent(scanId)}/events?after=${after}`,
      { token }
    ),

  getScanReport: (scanId: string, token?: string) =>
    request<{ status: string; report: Record<string, unknown> }>(
      `/v1/scans/${encodeURIComponent(scanId)}/report`,
      { token }
    ),

  deleteScan: (scanId: string, token?: string) =>
    request<void>(`/v1/scans/${encodeURIComponent(scanId)}`, {
      method: "DELETE",
      token,
    }),

  checkUrl: (url: string, token?: string) =>
    request<{
      verdict: string;
      source?: string;
      reason?: string;
      riskScore?: number;
      evidence?: string[];
    }>("/v1/url/check", {
      method: "POST",
      body: JSON.stringify({ url }),
      token,
    }),

  getThreatFeed: (token?: string) =>
    request<{ version?: string; indicators?: Array<Record<string, unknown>> }>(
      "/v1/threat-feed",
      { token }
    ),

  listCampaigns: (token?: string) =>
    request<{ campaigns: Array<Record<string, unknown>> }>("/v1/campaigns", {
      token,
    }),

  getCampaignGraph: (campaignId: string, token?: string) =>
    request<{ nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> }>(
      `/v1/campaigns/${encodeURIComponent(campaignId)}/graph`,
      { token }
    ),

  searchPatterns: (query: string, token?: string) =>
    request<{ results: Array<Record<string, unknown>> }>("/v1/patterns/search", {
      method: "POST",
      body: JSON.stringify({ query }),
      token,
    }),

  analyzePrivacy: (text: string, token?: string) =>
    request<{ detectedTypes: string[]; redactedCount: number }>(
      "/v1/privacy/analyze",
      { method: "POST", body: JSON.stringify({ text }), token }
    ),

  redactPrivacy: (text: string, token?: string) =>
    request<{ redactedText: string; detectedTypes: string[]; redactedCount: number }>(
      "/v1/privacy/redact",
      { method: "POST", body: JSON.stringify({ text }), token }
    ),

  analyzeIdentity: (
    payload: {
      claimedOrganization: string;
      senderEmail?: string;
      websiteUrl?: string;
      message?: string;
    },
    token?: string
  ) =>
    request<Record<string, unknown>>("/v1/identity/analyze", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    }),

  createIncident: (
    payload: {
      scanId?: string;
      scenarios: string[];
      language?: string;
      timeline?: Array<{ at: string; description: string }>;
    },
    token?: string
  ) =>
    request<{ incidentId?: string; plan: Record<string, unknown> }>("/v1/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    }),

  getIncident: (incidentId: string, token?: string) =>
    request<Record<string, unknown>>(
      `/v1/incidents/${encodeURIComponent(incidentId)}`,
      { token }
    ),
};
