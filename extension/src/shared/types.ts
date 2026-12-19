export type ProtectionMode = "smart" | "automatic" | "manual";

export type Verdict = "safe" | "suspicious" | "malicious" | "blocked" | "unknown";

export type ProtectionEventType = "BLOCKED" | "WARNING" | "SCANNED" | "ALLOWED";

export interface HistoryEvent {
  id: string;
  type: ProtectionEventType;
  domain: string;
  url: string;
  timestamp: string;
  verdict: Verdict;
  source: string;
  reason: string;
  riskScore?: number | null;
}

export interface ReputationEntry {
  domain: string;
  verdict: Verdict;
  source: string;
  reason: string;
  checkedAt: number;
  riskScore?: number | null;
  evidence?: string[];
}

export interface ExtensionSettings {
  protectionEnabled: boolean;
  mode: ProtectionMode;
  smartLinkInterception: boolean;
  dnrAutoBlock: boolean;
  offlineFallback: boolean;
  privacyRedactInputs: boolean;
  externalAiConsent: boolean;
  language: "en" | "hi" | "es";
  backendUrl: string;
  dashboardUrl: string;
}

export interface AccountSession {
  connected: boolean;
  sessionId?: string;
  expiresAt?: number;
  scopes?: string[];
}

export interface ExtensionState {
  settings: ExtensionSettings;
  blocklist: string[];
  feedDomains: string[];
  history: HistoryEvent[];
  reputationCache: Record<string, ReputationEntry>;
  account: AccountSession;
  backendOnline: boolean;
  lastFeedSync?: number;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  protectionEnabled: true,
  mode: "smart",
  smartLinkInterception: true,
  dnrAutoBlock: true,
  offlineFallback: true,
  privacyRedactInputs: true,
  externalAiConsent: false,
  language: "en",
  backendUrl: "http://localhost:8000",
  dashboardUrl: "http://localhost:3000",
};

export const DEFAULT_FEED_DOMAINS: string[] = [
  "phish-verify-login.example",
  "secure-kyc-update.test",
  "urgent-wallet-sync.invalid",
];
