export type ProtectionMode = "smart" | "automatic" | "manual";

/**
 * Display verdicts. There is deliberately no "safe": a provider with no record
 * means "no_threat_detected", and a failed or impossible lookup means "unknown".
 */
export type Verdict = "malicious" | "suspicious" | "no_threat_detected" | "blocked" | "unknown";

export type ProtectionEventType = "BLOCKED" | "WARNING" | "SCANNED" | "ALLOWED";

export interface HistoryEvent {
  id: string;
  type: ProtectionEventType;
  domain: string;
  /** Origin + path only; query strings and fragments are never stored. */
  url: string;
  timestamp: string;
  verdict: Verdict;
  source: string;
  reason: string;
  riskScore?: number | null;
}

export interface EvidenceItem {
  kind: string;
  source: string;
  detail: string;
  synthetic?: boolean;
}

export interface ReputationEntry {
  domain: string;
  url?: string;
  verdict: Verdict;
  /** BLOCK | WARN | NONE as decided by the backend enforcement policy (never by AI alone). */
  action?: "BLOCK" | "WARN" | "NONE";
  source: string;
  reason: string;
  checkedAt: number;
  expiresAt?: number;
  providerStatus?: string;
  notice?: string;
  evidence?: EvidenceItem[];
  /** true when the backend could not be reached and the verdict is local-only. */
  offline?: boolean;
  riskScore?: number | null;
}

export interface ExtensionSettings {
  protectionEnabled: boolean;
  mode: ProtectionMode;
  smartLinkInterception: boolean;
  dnrAutoBlock: boolean;
  offlineFallback: boolean;
  privacyRedactInputs: boolean;
  externalAiConsent: boolean;
  language: "en" | "hi" | "bn";
  backendUrl: string;
  dashboardUrl: string;
}

export interface AccountSession {
  connected: boolean;
  sessionId?: string;
  /** Access-token expiry (ms). Tokens are short-lived and refreshed automatically. */
  expiresAt?: number;
  sessionExpiresAt?: number;
  scopes?: string[];
  connectedAt?: number;
  /** Why the extension is not connected (e.g. revoked, browser restarted). */
  lastError?: string;
}

export interface FeedIndicator {
  indicatorId: string;
  target: string;
  scope: "domain" | "url" | string;
  verdict: string;
  source?: string;
  synthetic?: boolean;
  expiresAt?: number;
}

export interface FeedState {
  version: number;
  syncedAt?: number;
  expiresAt?: number;
  lastError?: string;
  lastAttemptAt?: number;
}

export interface ExtensionState {
  settings: ExtensionSettings;
  /** Personal blocklist (user-controlled). Kept separate from the synced feed. */
  blocklist: string[];
  /** Domains the user chose to always allow (overrides both lists). */
  allowlist: string[];
  feed: FeedIndicator[];
  feedState: FeedState;
  history: HistoryEvent[];
  reputationCache: Record<string, ReputationEntry>;
  account: AccountSession;
  backendOnline: boolean;
  backendCheckedAt?: number;
  dnr?: { personalRules: number; feedRules: number; lastError?: string; updatedAt?: number };
  /** Legacy field from older builds; migrated away on load. */
  feedDomains?: string[];
  lastFeedSync?: number;
}

const ENV = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const DEFAULT_SETTINGS: ExtensionSettings = {
  protectionEnabled: true,
  mode: "smart",
  smartLinkInterception: true,
  dnrAutoBlock: true,
  offlineFallback: true,
  privacyRedactInputs: true,
  externalAiConsent: false,
  language: "en",
  backendUrl: (ENV.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, ""),
  dashboardUrl: (ENV.VITE_DASHBOARD_URL || "http://localhost:3000").replace(/\/$/, ""),
};

export const URL_CHECK_TIMEOUT_MS = Number(ENV.VITE_URL_CHECK_TIMEOUT_MS || 2500);
export const FEED_SYNC_MINUTES = Number(ENV.VITE_THREAT_FEED_SYNC_MINUTES || 30);

/** Placeholder domains shipped by early builds as a fake "feed". Removed on migration. */
export const LEGACY_FAKE_FEED = ["phish-verify-login.example", "secure-kyc-update.test", "urgent-wallet-sync.invalid"];

export const VERDICT_LABEL: Record<Verdict, string> = {
  malicious: "Known malicious",
  suspicious: "Suspicious",
  no_threat_detected: "No known threat",
  blocked: "Blocked by your rule",
  unknown: "Unknown",
};
