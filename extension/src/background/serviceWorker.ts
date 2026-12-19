/**
 * NOXIS Shield background service worker (Manifest V3).
 *
 * - Enforcement is local and browser-native: Chrome Declarative Net Request rules for the
 *   personal blocklist and reviewer-approved feed indicators. These keep working offline.
 * - NOXIS Core (FastAPI) is consulted asynchronously for reputation checks and investigations.
 *   MV3 cannot block a navigation while waiting for the network, so lookups never gate loading.
 * - A failed lookup is "unknown", never "safe".
 */
import {
  DeepScanReport,
  DEFAULT_SETTINGS,
  ExtensionSettings,
  ExtensionState,
  FEED_SYNC_MINUTES,
  FeedIndicator,
  HistoryEvent,
  LEGACY_FAKE_FEED,
  ProtectionMode,
  ReputationEntry,
  URL_CHECK_TIMEOUT_MS,
  Verdict,
} from "../shared/types";

const STORAGE_KEY = "noxis_shield_state_v1";
const LEGACY_STORAGE_KEY = "fraudx_state_v1";
// chrome.storage.session: memory-only, cleared on browser restart, not readable by content scripts.
const TOKEN_KEY = "noxis_ext_token_v2";
const PAIRING_KEY = "noxis_pairing_pending";
const CACHE_TTL_MS = 10 * 60 * 1000;
const PAIRING_TTL_MS = 10 * 60 * 1000;
const PERSONAL_RULE_BASE = 1;
const FEED_RULE_BASE = 10_000;
const ALLOW_RULE_BASE = 20_000;
const MAX_FEED_RULES = 4_000;
const ALARM_FEED = "noxis-feed-sync";
const ALARM_TOKEN = "noxis-token-refresh";
const ALARM_HEALTH = "noxis-health";

interface StoredToken {
  token: string;
  sessionId: string;
  tokenExpiresAt: number;
  sessionExpiresAt?: number;
  scopes: string[];
  backendUrl: string;
}

// ---------------------------------------------------------------- state

let stateLock: Promise<unknown> = Promise.resolve();
/** Serialises read-modify-write cycles so concurrent messages cannot lose updates. */
function withState<T>(fn: (s: ExtensionState) => Promise<T> | T): Promise<T> {
  const run = stateLock.then(async () => {
    const s = await loadState();
    const out = await fn(s);
    await saveState(s);
    return out;
  });
  stateLock = run.catch(() => undefined);
  return run;
}

async function loadState(): Promise<ExtensionState> {
  const stored = await chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]);
  const raw = (stored[STORAGE_KEY] ?? stored[LEGACY_STORAGE_KEY]) as Partial<ExtensionState> | undefined;
  const settings: ExtensionSettings = { ...DEFAULT_SETTINGS, ...(raw?.settings ?? {}) };
  if (!["smart", "automatic", "manual"].includes(settings.mode)) settings.mode = "smart";
  if ((settings.language as string) === "es") settings.language = "en";
  return {
    settings,
    blocklist: Array.isArray(raw?.blocklist) ? raw!.blocklist.filter(isValidDomain) : [],
    allowlist: Array.isArray(raw?.allowlist) ? raw!.allowlist.filter(isValidDomain) : [],
    // Old builds stored a hard-coded fake feed; it is discarded, never migrated.
    feed: Array.isArray(raw?.feed) ? raw!.feed : [],
    feedState: raw?.feedState ?? { version: 0 },
    history: Array.isArray(raw?.history) ? raw!.history.map(migrateHistory) : [],
    reputationCache: raw?.reputationCache && typeof raw.reputationCache === "object" ? pruneCache(raw.reputationCache) : {},
    account: raw?.account ?? { connected: false },
    backendOnline: Boolean(raw?.backendOnline),
    backendCheckedAt: raw?.backendCheckedAt,
    dnr: raw?.dnr,
  };
}

function migrateHistory(h: HistoryEvent): HistoryEvent {
  const v = h.verdict as string;
  return { ...h, verdict: (v === "safe" ? "no_threat_detected" : v) as Verdict, url: stripQuery(h.url) };
}

function pruneCache(c: Record<string, ReputationEntry>): Record<string, ReputationEntry> {
  const now = Date.now();
  const out: Record<string, ReputationEntry> = {};
  for (const [k, v] of Object.entries(c)) {
    if ((v.verdict as string) === "safe") continue; // legacy fake verdicts
    if (now - v.checkedAt < CACHE_TTL_MS) out[k] = v;
  }
  return out;
}

async function saveState(state: ExtensionState): Promise<void> {
  delete state.feedDomains;
  delete state.lastFeedSync;
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  await chrome.storage.local.remove(LEGACY_STORAGE_KEY);
}

// ---------------------------------------------------------------- helpers

function isValidDomain(d: unknown): d is string {
  return typeof d === "string" && /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z0-9-]{2,63}$/i.test(d) && !LEGACY_FAKE_FEED.includes(d);
}

function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return "";
  }
}

function stripQuery(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}`;
  } catch {
    return "";
  }
}

function matchesDomain(host: string, list: string[]): string | undefined {
  const h = host.toLowerCase();
  return list.find((d) => h === d || h.endsWith(`.${d}`));
}

function backendVerdict(v: string): Verdict {
  switch (v) {
    case "VERIFIED_MALICIOUS":
      return "malicious";
    case "SUSPICIOUS":
      return "suspicious";
    case "NO_THREAT_DETECTED":
      return "no_threat_detected";
    default:
      return "unknown";
  }
}

function appendHistory(state: ExtensionState, event: Omit<HistoryEvent, "id" | "timestamp">): void {
  const next: HistoryEvent = {
    ...event,
    url: stripQuery(event.url),
    id: `evt-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
    timestamp: new Date().toISOString(),
  };
  state.history = [next, ...state.history].slice(0, 200);
}

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  arr.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------------------------------------------------------------- backend client

class BackendError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function getToken(): Promise<StoredToken | null> {
  const s = await chrome.storage.session.get(TOKEN_KEY);
  return (s[TOKEN_KEY] as StoredToken | undefined) ?? null;
}

async function api<T>(
  settings: ExtensionSettings,
  path: string,
  init: { method?: string; body?: unknown; auth?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.auth !== false) {
    const tok = await ensureFreshToken(settings);
    if (!tok) throw new BackendError(401, "NOT_CONNECTED", "NOXIS Shield is not connected to an account.");
    headers.Authorization = `Bearer ${tok.token}`;
  }
  let res: Response;
  try {
    res = await fetch(`${settings.backendUrl}${path}`, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? 8000),
      credentials: "omit",
    });
  } catch (e) {
    const timeout = e instanceof DOMException && e.name === "TimeoutError";
    throw new BackendError(0, timeout ? "TIMEOUT" : "NETWORK_ERROR", timeout ? "NOXIS Core timed out." : "NOXIS Core is unreachable.");
  }
  if (!res.ok) {
    let code = "HTTP_ERROR";
    let msg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      msg = body.error?.message ?? msg;
    } catch {
      /* ignore */
    }
    if (res.status === 401 && init.auth !== false) await handleAuthFailure(code);
    throw new BackendError(res.status, code, msg);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

async function handleAuthFailure(code: string): Promise<void> {
  await chrome.storage.session.remove(TOKEN_KEY);
  await withState((s) => {
    s.account = {
      connected: false,
      lastError:
        code === "SESSION_REVOKED"
          ? "This browser was disconnected from your NOXIS account."
          : code === "TOKEN_EXPIRED"
            ? "Session expired. Connect your account again."
            : "Authentication failed. Connect your account again.",
    };
  });
}

let refreshing: Promise<StoredToken | null> | null = null;

async function ensureFreshToken(settings: ExtensionSettings): Promise<StoredToken | null> {
  const tok = await getToken();
  if (!tok) return null;
  if (tok.backendUrl !== settings.backendUrl) return null; // never send a token to a different backend
  if (tok.tokenExpiresAt - Date.now() > 120_000) return tok;
  if (tok.tokenExpiresAt <= Date.now()) {
    await handleAuthFailure("TOKEN_EXPIRED");
    return null;
  }
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${settings.backendUrl}/v1/extension/refresh`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tok.token}` },
        signal: AbortSignal.timeout(8000),
        credentials: "omit",
      });
      if (res.status === 401) {
        const code = ((await res.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? "TOKEN_EXPIRED";
        await handleAuthFailure(code);
        return null;
      }
      if (!res.ok) return tok; // transient; keep the still-valid token
      const body = (await res.json()) as { token: string; tokenExpiresAt: number };
      const next: StoredToken = { ...tok, token: body.token, tokenExpiresAt: body.tokenExpiresAt };
      await chrome.storage.session.set({ [TOKEN_KEY]: next });
      await withState((s) => {
        s.account = { ...s.account, connected: true, expiresAt: body.tokenExpiresAt, lastError: undefined };
      });
      return next;
    } catch {
      return tok;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function checkHealth(settings: ExtensionSettings): Promise<boolean> {
  try {
    const res = await fetch(`${settings.backendUrl}/health`, { signal: AbortSignal.timeout(3000), credentials: "omit" });
    return res.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- DNR

/** Feed indicators enforced as DNR block rules: only reviewer-approved, verified-malicious, unexpired, domain scope. */
function enforceableFeed(state: ExtensionState): FeedIndicator[] {
  const now = Date.now();
  return state.feed.filter(
    (i) => i.verdict === "VERIFIED_MALICIOUS" && i.scope === "domain" && isValidDomain(i.target) && (!i.expiresAt || i.expiresAt > now)
  );
}

async function syncDnrRules(state: ExtensionState): Promise<void> {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);
  const rules: chrome.declarativeNetRequest.Rule[] = [];
  const on = state.settings.protectionEnabled;
  const MAIN = [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME];

  const redirect = (domain: string, source: string): chrome.declarativeNetRequest.RuleAction => ({
    type: chrome.declarativeNetRequest.RuleActionType.REDIRECT,
    redirect: { extensionPath: `/warning.html?domain=${encodeURIComponent(domain)}&verdict=blocked&source=${source}` },
  });

  if (on) {
    // Personal blocklist: enforced in every mode (user-controlled).
    state.blocklist.slice(0, 5000).forEach((domain, i) =>
      rules.push({ id: PERSONAL_RULE_BASE + i, priority: 1, action: redirect(domain, "personal"), condition: { requestDomains: [domain], resourceTypes: MAIN } })
    );
    // Synced feed: automatic mode only, and only if the user kept feed enforcement on.
    if (state.settings.mode === "automatic" && state.settings.dnrAutoBlock) {
      enforceableFeed(state)
        .filter((i) => !state.blocklist.includes(i.target))
        .slice(0, MAX_FEED_RULES)
        .forEach((ind, i) =>
          rules.push({ id: FEED_RULE_BASE + i, priority: 1, action: redirect(ind.target, "feed"), condition: { requestDomains: [ind.target], resourceTypes: MAIN } })
        );
    }
    // Allowlist overrides both (higher priority).
    state.allowlist.slice(0, 1000).forEach((domain, i) =>
      rules.push({ id: ALLOW_RULE_BASE + i, priority: 10, action: { type: chrome.declarativeNetRequest.RuleActionType.ALLOW }, condition: { requestDomains: [domain], resourceTypes: MAIN } })
    );
  }

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: rules });
    state.dnr = {
      personalRules: rules.filter((r) => r.id < FEED_RULE_BASE).length,
      feedRules: rules.filter((r) => r.id >= FEED_RULE_BASE && r.id < ALLOW_RULE_BASE).length,
      updatedAt: Date.now(),
    };
  } catch (e) {
    // Leave previously installed rules in place; report the error.
    state.dnr = { ...(state.dnr ?? { personalRules: 0, feedRules: 0 }), lastError: e instanceof Error ? e.message : String(e) };
  }
}

/** Temporary "proceed anyway" exception: session-scoped allow rule, cleared on browser restart. */
async function allowTemporarily(domain: string, minutes: number): Promise<void> {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const id = 30_000 + (rules.reduce((m, r) => Math.max(m, r.id - 30_000), 0) % 5000) + 1;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: rules.filter((r) => r.condition.requestDomains?.includes(domain)).map((r) => r.id),
    addRules: [
      {
        id,
        priority: 20,
        action: { type: chrome.declarativeNetRequest.RuleActionType.ALLOW },
        condition: { requestDomains: [domain], resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME] },
      },
    ],
  });
  await chrome.alarms.create(`noxis-unallow:${id}`, { delayInMinutes: Math.max(1, minutes) });
}

// ---------------------------------------------------------------- threat feed

function validateFeed(body: unknown): { version: number; expiresAt?: number; add: FeedIndicator[]; revoke: string[] } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.version !== "number" || !Array.isArray(b.add) || !Array.isArray(b.revoke)) return null;
  const add: FeedIndicator[] = [];
  for (const raw of b.add as Array<Record<string, unknown>>) {
    if (typeof raw?.indicatorId !== "string" || typeof raw.target !== "string" || typeof raw.verdict !== "string") return null;
    add.push({
      indicatorId: raw.indicatorId,
      target: raw.target.toLowerCase(),
      scope: String(raw.scope ?? "domain"),
      verdict: raw.verdict,
      source: typeof raw.source === "string" ? raw.source : undefined,
      synthetic: Boolean(raw.synthetic),
      expiresAt: typeof raw.expiresAt === "number" ? raw.expiresAt : undefined,
    });
  }
  const revoke = (b.revoke as Array<Record<string, unknown>>).map((r) => String(r?.indicatorId ?? "")).filter(Boolean);
  return { version: b.version, expiresAt: typeof b.expiresAt === "number" ? b.expiresAt : undefined, add, revoke };
}

async function syncFeed(): Promise<{ ok: boolean; error?: string; count?: number }> {
  const { settings } = await loadState();
  let feed: ReturnType<typeof validateFeed> = null;
  let failure: BackendError | null = null;
  try {
    // Full snapshot (since=0) keeps removal semantics simple: anything not present is withdrawn.
    const body = await api<unknown>(settings, "/v1/threat-feed?since=0", { timeoutMs: 10_000 });
    feed = validateFeed(body);
    if (!feed) failure = new BackendError(0, "INVALID_FEED", "Threat feed failed schema validation; existing rules kept.");
  } catch (e) {
    failure = e instanceof BackendError ? e : new BackendError(0, "ERROR", String(e));
  }
  return withState(async (state) => {
    state.feedState.lastAttemptAt = Date.now();
    if (failure || !feed) {
      state.feedState.lastError = failure?.message ?? "unknown error";
      if (failure && (failure.code === "NETWORK_ERROR" || failure.code === "TIMEOUT")) state.backendOnline = false;
      // Existing feed and DNR rules are intentionally preserved on failure.
      return { ok: false, error: state.feedState.lastError };
    }
    const revoked = new Set(feed.revoke);
    const byId = new Map<string, FeedIndicator>();
    for (const i of feed.add) if (!revoked.has(i.indicatorId)) byId.set(i.indicatorId, i);
    state.feed = [...byId.values()];
    state.feedState = { version: feed.version, syncedAt: Date.now(), expiresAt: feed.expiresAt, lastAttemptAt: Date.now() };
    state.backendOnline = true;
    await syncDnrRules(state);
    return { ok: true, count: state.feed.length };
  });
}

// ---------------------------------------------------------------- URL evaluation

function localVerdict(rawUrl: string, state: ExtensionState): ReputationEntry | null {
  const domain = normalizeDomain(rawUrl);
  if (!domain) return null;
  if (matchesDomain(domain, state.allowlist)) return null;
  const personal = matchesDomain(domain, state.blocklist);
  if (personal) {
    return { domain, url: stripQuery(rawUrl), verdict: "blocked", action: "BLOCK", source: "Your blocklist", reason: `Matches your blocking rule for ${personal}.`, checkedAt: Date.now() };
  }
  const ind = state.feed.find((i) => i.scope === "domain" && (domain === i.target || domain.endsWith(`.${i.target}`)));
  if (ind) {
    const mal = ind.verdict === "VERIFIED_MALICIOUS";
    return {
      domain,
      url: stripQuery(rawUrl),
      verdict: mal ? "malicious" : "suspicious",
      action: mal ? "BLOCK" : "WARN",
      source: `NOXIS reviewed threat feed${ind.synthetic ? " (synthetic test indicator)" : ""}`,
      reason: `Matches reviewed indicator ${ind.target} (${ind.verdict}).`,
      checkedAt: Date.now(),
      evidence: [{ kind: "reviewed_indicator", source: ind.source ?? "NOXIS", detail: ind.target, synthetic: ind.synthetic }],
    };
  }
  return null;
}

interface Evaluation {
  entry: ReputationEntry;
  online?: boolean;
  cacheKey?: string;
}

/** Network calls happen outside the state lock; callers merge the result with applyEvaluation. */
async function evaluateUrl(rawUrl: string, state: ExtensionState, opts: { useCache?: boolean } = {}): Promise<Evaluation> {
  const entry = await evaluateUrlInner(rawUrl, state, opts);
  return entry;
}

function applyEvaluation(s: ExtensionState, ev: Evaluation): void {
  if (ev.online !== undefined) s.backendOnline = ev.online;
  if (ev.cacheKey && !ev.entry.offline) s.reputationCache[ev.cacheKey] = ev.entry;
}

async function evaluateUrlInner(rawUrl: string, state: ExtensionState, opts: { useCache?: boolean }): Promise<Evaluation> {
  const domain = normalizeDomain(rawUrl);
  if (!domain) {
    return { entry: { domain: "", verdict: "unknown", source: "NOXIS Shield", reason: "Only http(s) pages can be checked.", checkedAt: Date.now() } };
  }
  const local = localVerdict(rawUrl, state);
  if (local && local.action === "BLOCK") return { entry: local };

  const cacheKey = stripQuery(rawUrl) || domain;
  const cached = state.reputationCache[cacheKey];
  if (opts.useCache !== false && cached && Date.now() - cached.checkedAt < CACHE_TTL_MS && !cached.offline) return { entry: cached };

  try {
    const res = await api<{
      verdict: string;
      enforcement: { action: "BLOCK" | "WARN" | "NONE"; reason: string };
      evidence: Array<{ kind: string; source: string; detail: string; synthetic?: boolean }>;
      providerStatus: string;
      notice: string;
      checkedAt: number;
      expiresAt: number;
    }>(state.settings, "/v1/url/check", {
      body: { url: rawUrl, requestId: `ext-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}` },
      timeoutMs: URL_CHECK_TIMEOUT_MS + 1500,
    });
    const entry: ReputationEntry = {
      domain,
      url: stripQuery(rawUrl),
      verdict: backendVerdict(res.verdict),
      action: res.enforcement?.action ?? "NONE",
      source: "NOXIS Core",
      reason: res.enforcement?.reason || res.notice,
      notice: res.notice,
      providerStatus: res.providerStatus,
      checkedAt: Date.now(),
      expiresAt: res.expiresAt,
      evidence: (res.evidence ?? []).map((e) => ({ kind: e.kind, source: e.source, detail: e.detail, synthetic: e.synthetic })),
    };
    // A local reviewed SUSPICIOUS match is still surfaced if the backend found nothing stronger.
    if (local && entry.verdict !== "malicious" && entry.verdict !== "suspicious") return { entry: { ...local, notice: entry.notice }, online: true };
    return { entry, online: true, cacheKey };
  } catch (e) {
    const err = e instanceof BackendError ? e : new BackendError(0, "ERROR", String(e));
    const online = err.code === "NETWORK_ERROR" || err.code === "TIMEOUT" ? false : undefined;
    if (local) return { entry: { ...local, offline: true }, online };
    return { online, entry: {
      domain,
      url: stripQuery(rawUrl),
      verdict: "unknown",
      action: "NONE",
      source: err.code === "NOT_CONNECTED" ? "Not connected" : "NOXIS Core unavailable",
      reason:
        err.code === "NOT_CONNECTED"
          ? "Connect NOXIS Shield to your account to check reputation. Only your local rules were applied."
          : `${err.message} No live reputation is available; this does not mean the site is safe.`,
      checkedAt: Date.now(),
      offline: true,
    } };
  }
}

// ---------------------------------------------------------------- pairing

async function startPairing(): Promise<{ url: string }> {
  const verifierBytes = crypto.getRandomValues(new Uint8Array(48));
  const verifier = b64url(verifierBytes);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  await chrome.storage.session.set({ [PAIRING_KEY]: { verifier, challenge, createdAt: Date.now() } });
  const { settings } = await loadState();
  const url = `${settings.dashboardUrl}/extension?pair=${encodeURIComponent(challenge)}`;
  await chrome.tabs.create({ url });
  return { url };
}

async function completePairing(code: string, challenge?: string): Promise<ExtensionState> {
  const pend = (await chrome.storage.session.get(PAIRING_KEY))[PAIRING_KEY] as { verifier: string; challenge: string; createdAt: number } | undefined;
  if (!pend || Date.now() - pend.createdAt > PAIRING_TTL_MS) throw new Error("No pairing in progress (or it expired). Choose Connect Account again.");
  if (challenge && challenge !== pend.challenge) throw new Error("Pairing response did not match this browser's request.");
  const cleaned = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(cleaned)) throw new Error("Enter the 8-character code shown on the NOXIS website.");
  const state = await loadState();
  const res = await api<{ sessionId: string; token: string; tokenExpiresAt: number; sessionExpiresAt: number; scopes: string[] }>(
    state.settings,
    "/v1/extension/pair",
    { body: { pairingCode: cleaned, codeVerifier: pend.verifier, label: "NOXIS Shield" }, auth: false }
  );
  await chrome.storage.session.remove(PAIRING_KEY);
  const stored: StoredToken = {
    token: res.token,
    sessionId: res.sessionId,
    tokenExpiresAt: res.tokenExpiresAt,
    sessionExpiresAt: res.sessionExpiresAt,
    scopes: res.scopes,
    backendUrl: state.settings.backendUrl,
  };
  await chrome.storage.session.set({ [TOKEN_KEY]: stored });
  const next = await withState((s) => {
    s.account = { connected: true, sessionId: res.sessionId, expiresAt: res.tokenExpiresAt, sessionExpiresAt: res.sessionExpiresAt, scopes: res.scopes, connectedAt: Date.now() };
    s.backendOnline = true;
    return s;
  });
  void syncFeed();
  return next;
}

async function disconnect(): Promise<void> {
  const state = await loadState();
  const tok = await getToken();
  if (tok) {
    try {
      await api(state.settings, "/v1/extension/revoke", { body: {} });
    } catch {
      /* revoke best-effort; local token is removed regardless */
    }
  }
  await chrome.storage.session.remove([TOKEN_KEY, PAIRING_KEY]);
  await withState((s) => {
    s.account = { connected: false };
  });
}

// ---------------------------------------------------------------- lifecycle

async function scheduleAlarms(): Promise<void> {
  await chrome.alarms.clear("fraudx-feed-sync");
  await chrome.alarms.create(ALARM_FEED, { periodInMinutes: Math.max(5, FEED_SYNC_MINUTES), delayInMinutes: 1 });
  await chrome.alarms.create(ALARM_TOKEN, { periodInMinutes: 5 });
  await chrome.alarms.create(ALARM_HEALTH, { periodInMinutes: 2 });
}

/** On startup the session token is gone (memory-only); reflect that honestly. */
async function reconcileSession(): Promise<void> {
  const tok = await getToken();
  await withState(async (s) => {
    if (s.account.connected && !tok) {
      s.account = { connected: false, lastError: "Browser restarted: connect your account again (tokens are kept in memory only)." };
    }
    await syncDnrRules(s);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await reconcileSession();
    await scheduleAlarms();
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    await reconcileSession();
    await scheduleAlarms();
  })();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  void (async () => {
    if (alarm.name.startsWith("noxis-unallow:")) {
      const id = Number(alarm.name.split(":")[1]);
      if (id) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] });
      return;
    }
    const state = await loadState();
    if (alarm.name === ALARM_FEED || alarm.name === "fraudx-feed-sync") {
      if (await getToken()) await syncFeed();
    } else if (alarm.name === ALARM_TOKEN) {
      await ensureFreshToken(state.settings);
    } else if (alarm.name === ALARM_HEALTH) {
      const online = await checkHealth(state.settings);
      await withState((s) => {
        s.backendOnline = online;
        s.backendCheckedAt = Date.now();
      });
    }
  })();
});

// ---------------------------------------------------------------- messaging

/** Message types a content script (web page context) may send. Everything else requires an extension page. */
const CONTENT_ALLOWED = new Set(["CHECK_LINK", "GET_LINK_POLICY", "PAIRING_CODE_RECEIVED"]);

function isExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && !sender.tab && (sender.url ?? "").startsWith(`chrome-extension://${chrome.runtime.id}/`);
}

function isOwnExtensionTab(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && (sender.url ?? "").startsWith(`chrome-extension://${chrome.runtime.id}/`);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const msg = (message ?? {}) as Record<string, unknown>;
  const type = String(msg.type ?? "");
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ error: "forbidden" });
    return false;
  }
  const trusted = isExtensionPage(sender) || isOwnExtensionTab(sender);
  if (!trusted && !CONTENT_ALLOWED.has(type)) {
    sendResponse({ error: "forbidden" });
    return false;
  }

  void (async () => {
    try {
      sendResponse(await handle(type, msg, sender));
    } catch (e) {
      sendResponse({ error: e instanceof Error ? e.message : String(e) });
    }
  })();
  return true;
});

async function handle(type: string, msg: Record<string, unknown>, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (type) {
    case "GET_STATE": {
      const s = await loadState();
      const tok = await getToken();
      return { ...s, account: { ...s.account, connected: Boolean(tok) && s.account.connected } };
    }

    case "CHECK_BACKEND": {
      const s = await loadState();
      const online = await checkHealth(s.settings);
      return withState((st) => {
        st.backendOnline = online;
        st.backendCheckedAt = Date.now();
        return st;
      });
    }

    case "SET_MODE": {
      const mode = msg.mode as ProtectionMode;
      if (!["smart", "automatic", "manual"].includes(mode)) throw new Error("invalid mode");
      return withState(async (s) => {
        s.settings.mode = mode;
        await syncDnrRules(s);
        return s;
      });
    }

    case "TOGGLE_PROTECTION":
      return withState(async (s) => {
        s.settings.protectionEnabled = !s.settings.protectionEnabled;
        await syncDnrRules(s);
        return s;
      });

    case "UPDATE_SETTINGS": {
      const patch = (msg.patch ?? {}) as Partial<ExtensionSettings>;
      for (const k of ["backendUrl", "dashboardUrl"] as const) {
        if (patch[k] !== undefined) {
          const u = new URL(String(patch[k]));
          if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) {
            throw new Error(`${k} must use https (http allowed only for localhost).`);
          }
          patch[k] = u.origin;
        }
      }
      return withState(async (s) => {
        const backendChanged = patch.backendUrl && patch.backendUrl !== s.settings.backendUrl;
        s.settings = { ...s.settings, ...patch };
        if (backendChanged) {
          await chrome.storage.session.remove(TOKEN_KEY);
          s.account = { connected: false, lastError: "Backend changed: connect your account again." };
          s.reputationCache = {};
        }
        await syncDnrRules(s);
        return s;
      });
    }

    case "BLOCK_DOMAIN": {
      const domain = normalizeDomain(String(msg.domain ?? ""));
      if (!isValidDomain(domain)) throw new Error("Enter a valid domain, e.g. example.com");
      return withState(async (s) => {
        if (!s.blocklist.includes(domain)) {
          s.blocklist = [domain, ...s.blocklist];
          s.allowlist = s.allowlist.filter((d) => d !== domain);
          appendHistory(s, { type: "BLOCKED", domain, url: `https://${domain}/`, verdict: "blocked", source: "Your blocklist", reason: "You added this domain to your blocklist." });
        }
        await syncDnrRules(s);
        return s;
      });
    }

    case "UNBLOCK_DOMAIN": {
      const domain = normalizeDomain(String(msg.domain ?? ""));
      return withState(async (s) => {
        s.blocklist = s.blocklist.filter((d) => d !== domain);
        await syncDnrRules(s);
        return s;
      });
    }

    case "ALLOW_DOMAIN": {
      const domain = normalizeDomain(String(msg.domain ?? ""));
      if (!isValidDomain(domain)) throw new Error("Enter a valid domain.");
      return withState(async (s) => {
        if (!s.allowlist.includes(domain)) s.allowlist = [domain, ...s.allowlist];
        s.blocklist = s.blocklist.filter((d) => d !== domain);
        await syncDnrRules(s);
        return s;
      });
    }

    case "REMOVE_ALLOW": {
      const domain = normalizeDomain(String(msg.domain ?? ""));
      return withState(async (s) => {
        s.allowlist = s.allowlist.filter((d) => d !== domain);
        await syncDnrRules(s);
        return s;
      });
    }

    case "ALLOW_TEMPORARILY": {
      const domain = normalizeDomain(String(msg.domain ?? ""));
      if (!isValidDomain(domain)) throw new Error("invalid domain");
      await allowTemporarily(domain, Number(msg.minutes ?? 10));
      await withState((s) =>
        appendHistory(s, { type: "ALLOWED", domain, url: `https://${domain}/`, verdict: "unknown", source: "You", reason: "Temporarily allowed for 10 minutes from the warning page." })
      );
      return { ok: true };
    }

    case "CLEAR_HISTORY":
      return withState((s) => {
        s.history = [];
        s.reputationCache = {};
        return s;
      });

    case "SYNC_FEED":
      return syncFeed();

    case "GET_DNR_RULES": {
      const [dynamic, session] = await Promise.all([chrome.declarativeNetRequest.getDynamicRules(), chrome.declarativeNetRequest.getSessionRules()]);
      return { dynamic, session };
    }

    case "SCAN_URL": {
      const rawUrl = String(msg.url ?? "");
      const ev = await evaluateUrl(rawUrl, await loadState(), { useCache: msg.fresh !== true });
      const entry = ev.entry;
      return withState((s) => {
        applyEvaluation(s, ev);
        if (entry.domain) {
          appendHistory(s, {
            type: entry.verdict === "blocked" || entry.verdict === "malicious" ? "BLOCKED" : entry.verdict === "suspicious" ? "WARNING" : "SCANNED",
            domain: entry.domain,
            url: rawUrl,
            verdict: entry.verdict,
            source: entry.source,
            reason: entry.reason,
          });
        }
        return entry;
      });
    }

    case "DEEP_SCAN_URL": {
      // User-initiated only. NOXIS Core fetches the page server-side; this browser never loads it.
      const s = await loadState();
      const rawUrl = String(msg.url ?? "").trim().slice(0, 2048);
      if (!rawUrl) throw new Error("Enter a URL to scan.");
      const report = await api<DeepScanReport>(s.settings, "/v1/url/deep-scan", {
        body: { url: rawUrl, fresh: msg.fresh === true },
        timeoutMs: 75_000,
      });
      await withState((st) => {
        if (report.domain) {
          appendHistory(st, {
            type: report.verdict === "dangerous" ? "BLOCKED" : report.verdict === "suspicious" || report.verdict === "caution" ? "WARNING" : "SCANNED",
            domain: report.domain,
            url: stripQuery(rawUrl.includes("://") ? rawUrl : `https://${rawUrl}`),
            verdict: report.verdict === "dangerous" ? "malicious" : report.verdict === "suspicious" ? "suspicious" : report.verdict === "likely_safe" ? "no_threat_detected" : "unknown",
            source: "NOXIS deep scan",
            reason: report.verdictText,
          });
        }
        return st;
      });
      return report;
    }

    case "GET_SCAN_REPORT": {
      const s = await loadState();
      const scanId = String(msg.scanId ?? "");
      if (!/^[a-z0-9]{10,64}$/i.test(scanId)) throw new Error("Invalid scan id.");
      return api<{ status: string; report: unknown }>(s.settings, `/v1/scans/${encodeURIComponent(scanId)}/report`, { timeoutMs: 10_000 });
    }

    case "CREATE_INVESTIGATION": {
      const s = await loadState();
      const text = String(msg.text ?? "").slice(0, 20_000);
      const inputType = String(msg.inputType ?? "url");
      if (!text.trim()) throw new Error("Nothing to investigate.");
      const res = await api<{ scanId: string; status: string }>(s.settings, "/v1/scans", {
        body: {
          inputType,
          text,
          consent: { externalAi: Boolean(msg.externalAi ?? s.settings.externalAiConsent), externalImage: false, reputationLookup: true },
          preferredLanguage: s.settings.language,
        },
        timeoutMs: 15_000,
      });
      const url = `${s.settings.dashboardUrl}/investigation/${encodeURIComponent(res.scanId)}`;
      if (msg.open !== false) await chrome.tabs.create({ url });
      return { scanId: res.scanId, url };
    }

    case "GET_LINK_POLICY": {
      const s = await loadState();
      return {
        enabled: s.settings.protectionEnabled && s.settings.smartLinkInterception && s.settings.mode !== "manual",
        mode: s.settings.mode,
      };
    }

    case "CHECK_LINK": {
      const rawUrl = String(msg.url ?? "");
      const current = await loadState();
      if (!current.settings.protectionEnabled || !current.settings.smartLinkInterception || current.settings.mode === "manual") return { intercept: false };
      const ev = await evaluateUrl(rawUrl, current);
      const entry = ev.entry;
      return withState((s) => {
        applyEvaluation(s, ev);
        // Interception follows evidence-backed enforcement only. Unknown / offline never blocks.
        const intercept = entry.action === "BLOCK" || entry.action === "WARN" || entry.verdict === "suspicious" || entry.verdict === "malicious";
        if (intercept) {
          appendHistory(s, {
            type: entry.action === "BLOCK" ? "BLOCKED" : "WARNING",
            domain: entry.domain,
            url: rawUrl,
            verdict: entry.verdict,
            source: entry.source,
            reason: entry.reason,
          });
        }
        return { intercept, entry };
      });
    }

    case "START_PAIRING":
      return startPairing();

    case "PAIRING_CODE_RECEIVED": {
      // From the content script on the dashboard origin only.
      const s = await loadState();
      const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : "");
      if (origin !== new URL(s.settings.dashboardUrl).origin) throw new Error("Pairing code from an untrusted origin was ignored.");
      return completePairing(String(msg.pairingCode ?? ""), String(msg.challenge ?? ""));
    }

    case "EXCHANGE_PAIRING_CODE":
      return completePairing(String(msg.code ?? ""));

    case "DISCONNECT_ACCOUNT":
      await disconnect();
      return loadState();

    default:
      throw new Error(`Unknown message: ${type}`);
  }
}
