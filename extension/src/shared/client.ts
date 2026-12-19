import {
  DEFAULT_FEED_DOMAINS,
  DEFAULT_SETTINGS,
  ExtensionSettings,
  ExtensionState,
  ProtectionMode,
  ReputationEntry,
} from "./types";

const hasChromeRuntime =
  typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);

export async function sendBgMessage<T = unknown>(
  type: string,
  payload?: Record<string, unknown>
): Promise<T> {
  if (!hasChromeRuntime) {
    return fallbackMock<T>(type, payload);
  }
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (response) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve(response as T);
    });
  });
}

export async function getActiveTabInfo(): Promise<{
  url: string;
  domain: string;
  tabId?: number;
}> {
  if (typeof chrome !== "undefined" && chrome.tabs?.query) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ?? "";
    return { url, domain: extractDomain(url), tabId: tab?.id };
  }
  return { url: "https://example.test", domain: "example.test" };
}

export function extractDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === "chrome:" || u.protocol === "chrome-extension:") {
      return "extension.internal";
    }
    return u.hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function openExtensionPage(page: string): void {
  if (typeof chrome !== "undefined" && chrome.runtime?.getURL && chrome.tabs?.create) {
    void chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    return;
  }
  window.open(page, "_blank", "noopener,noreferrer");
}

export function formatTime(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  return d.toTimeString().slice(0, 8);
}

// Local preview fallback when opened outside Chrome extension context (e.g. Vite preview)
const MOCK_STATE: ExtensionState = {
  settings: DEFAULT_SETTINGS,
  blocklist: ["phishing-demo.test"],
  feedDomains: DEFAULT_FEED_DOMAINS,
  history: [
    {
      id: "evt-1",
      type: "BLOCKED",
      domain: "phishing-demo.test",
      url: "https://phishing-demo.test/login",
      timestamp: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
      verdict: "blocked",
      source: "DNR Blocklist",
      reason: "Matched local DNR blocking rule.",
      riskScore: 96,
    },
    {
      id: "evt-2",
      type: "WARNING",
      domain: "suspicious-redirect.test",
      url: "https://suspicious-redirect.test/verify",
      timestamp: new Date(Date.now() - 1000 * 60 * 4).toISOString(),
      verdict: "suspicious",
      source: "Heuristic + Cache",
      reason: "Credential-harvesting keywords and lookalike path.",
      riskScore: 68,
    },
  ],
  reputationCache: {},
  account: { connected: false },
  backendOnline: false,
  lastFeedSync: Date.now(),
};

function fallbackMock<T>(type: string, payload?: Record<string, unknown>): T {
  if (type === "GET_STATE") return structuredClone(MOCK_STATE) as T;
  if (type === "SET_MODE" && payload?.mode) {
    MOCK_STATE.settings.mode = payload.mode as ProtectionMode;
    return structuredClone(MOCK_STATE) as T;
  }
  if (type === "TOGGLE_PROTECTION") {
    MOCK_STATE.settings.protectionEnabled = !MOCK_STATE.settings.protectionEnabled;
    return structuredClone(MOCK_STATE) as T;
  }
  if (type === "UPDATE_SETTINGS" && payload?.patch) {
    MOCK_STATE.settings = {
      ...MOCK_STATE.settings,
      ...(payload.patch as Partial<ExtensionSettings>),
    };
    return structuredClone(MOCK_STATE) as T;
  }
  if (type === "SCAN_URL") {
    const raw = String(payload?.url ?? "");
    const domain = extractDomain(raw) || raw;
    const isSuspicious =
      domain.includes("phish") ||
      domain.includes("verify") ||
      domain.includes("login") ||
      domain.includes("suspicious");
    const entry: ReputationEntry = {
      domain,
      verdict: MOCK_STATE.blocklist.includes(domain)
        ? "blocked"
        : isSuspicious
          ? "suspicious"
          : "safe",
      source: "Offline Heuristic Engine",
      reason: isSuspicious
        ? "Detected high-risk lure tokens in URL structure."
        : "No local threat indicators matched.",
      checkedAt: Date.now(),
      riskScore: isSuspicious ? 72 : 12,
      evidence: isSuspicious
        ? ["URL contains credential-harvesting lure token", "Unverified domain in offline cache"]
        : ["No DNR blocklist match", "No suspicious lexical indicators"],
    };
    return entry as T;
  }
  return structuredClone(MOCK_STATE) as T;
}
