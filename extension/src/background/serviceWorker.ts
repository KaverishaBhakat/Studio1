import {
  DEFAULT_FEED_DOMAINS,
  DEFAULT_SETTINGS,
  ExtensionSettings,
  ExtensionState,
  HistoryEvent,
  ProtectionMode,
  ReputationEntry,
} from "../shared/types";

const STORAGE_KEY = "noxis_shield_state_v1";
const LEGACY_STORAGE_KEY = "fraudx_state_v1";
const SESSION_TOKEN_KEY = "noxis_ext_token";
const LEGACY_SESSION_TOKEN_KEY = "fraudx_ext_token";
const CACHE_TTL_MS = 15 * 60 * 1000;

async function loadState(): Promise<ExtensionState> {
  const stored = await chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]);
  // Backward-compatible migration from FRAUDX storage key
  const raw = (stored[STORAGE_KEY] ?? stored[LEGACY_STORAGE_KEY]) as Partial<ExtensionState> | undefined;
  return {
    settings: { ...DEFAULT_SETTINGS, ...(raw?.settings ?? {}) },
    blocklist: Array.isArray(raw?.blocklist) ? raw.blocklist : [],
    feedDomains: Array.isArray(raw?.feedDomains)
      ? raw.feedDomains
      : DEFAULT_FEED_DOMAINS,
    history: Array.isArray(raw?.history) ? raw.history : [],
    reputationCache: raw?.reputationCache ?? {},
    account: raw?.account ?? { connected: false },
    backendOnline: Boolean(raw?.backendOnline),
    lastFeedSync: raw?.lastFeedSync,
  };
}

async function saveState(state: ExtensionState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    const withProto = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^www\./, "").split("/")[0] ?? "";
  }
}

async function syncDnrRules(state: ExtensionState): Promise<void> {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);

  if (!state.settings.protectionEnabled || !state.settings.dnrAutoBlock) {
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    }
    return;
  }

  const allDomains = Array.from(
    new Set([...state.blocklist, ...state.feedDomains].filter(Boolean))
  ).slice(0, 200);

  const addRules: chrome.declarativeNetRequest.Rule[] = allDomains.map(
    (domain, idx) => ({
      id: idx + 1,
      priority: 1,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.REDIRECT,
        redirect: {
          extensionPath: `/warning.html?domain=${encodeURIComponent(domain)}&verdict=blocked&source=dnr`,
        },
      },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME],
      },
    })
  );

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules,
  });
}

function evaluateOffline(
  rawUrl: string,
  state: ExtensionState
): ReputationEntry {
  const domain = normalizeDomain(rawUrl);
  const evidence: string[] = [];

  if (state.blocklist.includes(domain)) {
    return {
      domain,
      verdict: "blocked",
      source: "Personal Blocklist (DNR)",
      reason: "Domain is on your personal blocking rule list.",
      checkedAt: Date.now(),
      riskScore: 100,
      evidence: ["Matched user DNR blocklist rule"],
    };
  }

  if (state.feedDomains.includes(domain)) {
    return {
      domain,
      verdict: "malicious",
      source: "Threat Feed (Offline)",
      reason: "Matched verified indicator in local threat-feed cache.",
      checkedAt: Date.now(),
      riskScore: 95,
      evidence: ["Matched synced threat-feed indicator"],
    };
  }

  const lower = rawUrl.toLowerCase();
  const lureTokens = ["verify", "kyc", "wallet-sync", "login-update", "urgent", "phish"];
  for (const token of lureTokens) {
    if (lower.includes(token)) {
      evidence.push(`Suspicious lure token detected: "${token}"`);
    }
  }

  if (domain.split(".").length >= 4 || domain.includes("--")) {
    evidence.push("Deep subdomain or punycode-like host structure");
  }

  if (evidence.length > 0) {
    return {
      domain,
      verdict: "suspicious",
      source: "Offline Heuristic Engine",
      reason: "Heuristic signals indicate potential social-engineering risk.",
      checkedAt: Date.now(),
      riskScore: Math.min(84, 48 + evidence.length * 16),
      evidence,
    };
  }

  return {
    domain,
    verdict: "safe",
    source: "Offline Heuristic Engine",
    reason: "No local blocklist or suspicious lexical indicators matched.",
    checkedAt: Date.now(),
    riskScore: 10,
    evidence: ["No DNR match", "No lexical lure indicators"],
  };
}

async function checkUrlWithBackend(
  rawUrl: string,
  state: ExtensionState
): Promise<{ entry: ReputationEntry; backendOnline: boolean }> {
  const domain = normalizeDomain(rawUrl);
  const cached = state.reputationCache[domain];
  if (cached && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
    return { entry: cached, backendOnline: state.backendOnline };
  }

  const sessionStore = await chrome.storage.session.get([SESSION_TOKEN_KEY, LEGACY_SESSION_TOKEN_KEY]);
  const token = (sessionStore[SESSION_TOKEN_KEY] ?? sessionStore[LEGACY_SESSION_TOKEN_KEY]) as string | undefined;

  if (token) {
    try {
      const res = await fetch(`${state.settings.backendUrl}/v1/url/check`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: rawUrl }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          verdict?: ReputationEntry["verdict"];
          source?: string;
          reason?: string;
          riskScore?: number;
          evidence?: string[];
        };
        const entry: ReputationEntry = {
          domain,
          verdict: data.verdict ?? "unknown",
          source: data.source ?? "NOXIS Backend",
          reason: data.reason ?? "Evaluated by NOXIS threat intelligence.",
          checkedAt: Date.now(),
          riskScore: data.riskScore ?? null,
          evidence: data.evidence,
        };
        return { entry, backendOnline: true };
      }
    } catch {
      // Fall back to offline protection when backend is unavailable
    }
  }

  const offlineEntry = evaluateOffline(rawUrl, state);
  return { entry: offlineEntry, backendOnline: false };
}

function appendHistory(
  state: ExtensionState,
  event: Omit<HistoryEvent, "id" | "timestamp">
): void {
  const next: HistoryEvent = {
    ...event,
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  state.history = [next, ...state.history].slice(0, 100);
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    const state = await loadState();
    await saveState(state);
    await syncDnrRules(state);
    chrome.alarms.clear("fraudx-feed-sync");
    chrome.alarms.create("noxis-feed-sync", { periodInMinutes: 30 });
  })();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "noxis-feed-sync" && alarm.name !== "fraudx-feed-sync") return;
  void (async () => {
    const state = await loadState();
    state.lastFeedSync = Date.now();
    await saveState(state);
    await syncDnrRules(state);
  })();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    const state = await loadState();
    const msg = message as Record<string, unknown>;

    switch (msg.type) {
      case "GET_STATE": {
        sendResponse(state);
        return;
      }

      case "SET_MODE": {
        state.settings.mode = msg.mode as ProtectionMode;
        await saveState(state);
        sendResponse(state);
        return;
      }

      case "TOGGLE_PROTECTION": {
        state.settings.protectionEnabled = !state.settings.protectionEnabled;
        await saveState(state);
        await syncDnrRules(state);
        sendResponse(state);
        return;
      }

      case "UPDATE_SETTINGS": {
        const patch = (msg.patch ?? {}) as Partial<ExtensionSettings>;
        state.settings = { ...state.settings, ...patch };
        await saveState(state);
        await syncDnrRules(state);
        sendResponse(state);
        return;
      }

      case "BLOCK_DOMAIN": {
        const domain = normalizeDomain(String(msg.domain ?? ""));
        if (domain && !state.blocklist.includes(domain)) {
          state.blocklist = [domain, ...state.blocklist];
          appendHistory(state, {
            type: "BLOCKED",
            domain,
            url: `https://${domain}`,
            verdict: "blocked",
            source: "Personal Blocklist",
            reason: "Added domain to personal DNR blocklist.",
            riskScore: 100,
          });
          await saveState(state);
          await syncDnrRules(state);
        }
        sendResponse(state);
        return;
      }

      case "UNBLOCK_DOMAIN": {
        const domain = normalizeDomain(String(msg.domain ?? ""));
        state.blocklist = state.blocklist.filter((d) => d !== domain);
        await saveState(state);
        await syncDnrRules(state);
        sendResponse(state);
        return;
      }

      case "CLEAR_HISTORY": {
        state.history = [];
        await saveState(state);
        sendResponse(state);
        return;
      }

      case "SCAN_URL": {
        const rawUrl = String(msg.url ?? "");
        const { entry, backendOnline } = await checkUrlWithBackend(rawUrl, state);
        state.backendOnline = backendOnline;
        if (entry.domain) {
          state.reputationCache[entry.domain] = entry;
          appendHistory(state, {
            type:
              entry.verdict === "blocked" || entry.verdict === "malicious"
                ? "BLOCKED"
                : entry.verdict === "suspicious"
                  ? "WARNING"
                  : "SCANNED",
            domain: entry.domain,
            url: rawUrl,
            verdict: entry.verdict,
            source: entry.source,
            reason: entry.reason,
            riskScore: entry.riskScore,
          });
          await saveState(state);
        }
        sendResponse(entry);
        return;
      }

      case "CHECK_LINK": {
        if (!state.settings.protectionEnabled || !state.settings.smartLinkInterception) {
          sendResponse({ intercept: false });
          return;
        }
        if (state.settings.mode === "manual") {
          sendResponse({ intercept: false });
          return;
        }
        const rawUrl = String(msg.url ?? "");
        const { entry } = await checkUrlWithBackend(rawUrl, state);
        const shouldIntercept =
          entry.verdict === "blocked" ||
          entry.verdict === "malicious" ||
          (state.settings.mode === "automatic" && entry.verdict === "suspicious") ||
          (state.settings.mode === "smart" && entry.verdict === "suspicious");

        if (shouldIntercept) {
          appendHistory(state, {
            type: entry.verdict === "suspicious" ? "WARNING" : "BLOCKED",
            domain: entry.domain,
            url: rawUrl,
            verdict: entry.verdict,
            source: entry.source,
            reason: entry.reason,
            riskScore: entry.riskScore,
          });
          await saveState(state);
        }
        sendResponse({ intercept: shouldIntercept, entry });
        return;
      }

      case "CONNECT_ACCOUNT": {
        const token = String(msg.token ?? "").trim();
        if (token) {
          await chrome.storage.session.set({ [SESSION_TOKEN_KEY]: token });
          state.account = {
            connected: true,
            sessionId: `sess_${Date.now().toString(36)}`,
            expiresAt: Date.now() + 15 * 60 * 1000,
            scopes: ["url:check", "feed:read", "scan:create"],
          };
          await saveState(state);
        }
        sendResponse(state);
        return;
      }

      case "DISCONNECT_ACCOUNT": {
        await chrome.storage.session.remove(SESSION_TOKEN_KEY);
        state.account = { connected: false };
        await saveState(state);
        sendResponse(state);
        return;
      }

      default:
        sendResponse(state);
    }
  })();

  return true;
});
