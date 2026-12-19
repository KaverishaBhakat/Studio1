"use client";

/**
 * NOXIS Web authentication — Convex Auth (username + password). No Clerk.
 *
 * Tokens come from the Convex deployment's own auth mutations. The access token
 * (short-lived ES256 JWT) is what FastAPI verifies on every /v1/* call; the
 * refresh token is rotated through `auth:refreshSession`.
 *
 * Storage: localStorage (same as the Convex Auth React client), so a session works in every
 * tab, including tabs NOXIS Shield opens. Sign-out in one tab signs out all tabs via the
 * `storage` event. Never put tokens in URLs.
 */

export const CONVEX_URL = (process.env.NEXT_PUBLIC_CONVEX_URL || "").replace(/\/$/, "");

const STORE_KEY = "noxis_auth_v1";
const PREFS_KEY = "noxis_prefs_v1";
const REFRESH_MARGIN_MS = 15_000;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt?: number;
  userId: string;
}

export interface StoredAuth extends AuthTokens {
  username: string;
  name?: string | null;
  email?: string | null;
  accessExpiresAt: number;
}

type Profile = { username: string; name?: string | null; email?: string | null };

export interface NoxisPrefs {
  language: "en" | "hi" | "bn";
  privacyRedaction: boolean;
  externalAiDefault: boolean;
}

export class AuthError extends Error {
  code: string;
  constructor(message: string, code = "AUTH_ERROR") {
    super(message);
    this.code = code;
  }
}

function jwtExp(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp === "number" ? payload.exp * 1000 : Date.now() + 45_000;
  } catch {
    return Date.now() + 45_000;
  }
}

async function convexCall<T>(kind: "query" | "mutation", path: string, args: Record<string, unknown>, token?: string): Promise<T> {
  if (!CONVEX_URL) throw new AuthError("NEXT_PUBLIC_CONVEX_URL is not configured.", "NOT_CONFIGURED");
  let res: Response;
  try {
    res = await fetch(`${CONVEX_URL}/api/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ path, args, format: "json" }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AuthError("Authentication service unreachable.", "NETWORK_ERROR");
  }
  const body = (await res.json().catch(() => ({}))) as { status?: string; value?: T; errorMessage?: string; errorData?: { code?: string } };
  if (body.status !== "success") {
    const code = body.errorData?.code;
    if (code) throw new AuthError(AUTH_ERRORS[code] ?? `Request failed (${code}).`, code);
    const msg = body.errorMessage || `Convex ${kind} failed (${res.status})`;
    if (/unauth|not authenticated/i.test(msg)) throw new AuthError("Session expired. Sign in again.", "UNAUTHENTICATED");
    throw new AuthError(msg.replace(/\[Request ID: [^\]]+\]\s*/, "").split("\n")[0], "CONVEX_ERROR");
  }
  return body.value as T;
}

function readStore(): StoredAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch {
    return null;
  }
}

function writeStore(profile: Profile, tokens: AuthTokens): StoredAuth {
  const stored: StoredAuth = { ...tokens, ...profile, accessExpiresAt: jwtExp(tokens.accessToken) };
  window.localStorage.setItem(STORE_KEY, JSON.stringify(stored));
  window.dispatchEvent(new Event("noxis-auth"));
  return stored;
}

export function clearAuth(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORE_KEY);
  window.sessionStorage.removeItem(STORE_KEY); // pre-localStorage builds
  window.sessionStorage.removeItem("noxis_session_v1"); // legacy mock session
  window.dispatchEvent(new Event("noxis-auth"));
}

export function currentUser(): { username: string; name: string | null; email: string | null; userId: string } | null {
  const s = readStore();
  return s ? { username: s.username, name: s.name ?? null, email: s.email ?? null, userId: s.userId } : null;
}

type AuthResult = { status?: string; tokens?: AuthTokens; userError?: { error?: string } };

const AUTH_ERRORS: Record<string, string> = {
  INVALID_CREDENTIALS: "Incorrect username/email or password.",
  USER_NOT_FOUND: "Incorrect username/email or password.",
  USERNAME_TAKEN: "That username is already taken.",
  USERNAME_TOO_SHORT: "Username is too short.",
  USERNAME_TOO_LONG: "Username is too long.",
  USERNAME_HAS_INVALID_CHARACTERS: "Username can use letters, digits, dot, dash and underscore.",
  USERNAME_HAS_SURROUNDING_WHITESPACE: "Username cannot start or end with a space.",
  EMAIL_TAKEN: "An account with that email already exists.",
  INVALID_EMAIL: "Enter a valid email address.",
  INVALID_NAME: "Enter your name (up to 80 characters).",
  PASSWORD_TOO_SHORT: "Password is too short (use at least 8 characters).",
  PASSWORD_TOO_LONG: "Password is too long.",
  PASSWORD_TOO_COMMON: "That password is too common. Choose a less guessable one.",
  PASSWORD_HAS_SURROUNDING_WHITESPACE: "Password cannot start or end with a space.",
  RATE_LIMITED: "Too many attempts. Wait a moment and try again.",
};

async function finishAuth(r: AuthResult, fallback: Profile): Promise<StoredAuth> {
  if (!r?.tokens) {
    const code = r?.userError?.error ?? "AUTH_FAILED";
    throw new AuthError(AUTH_ERRORS[code] ?? `Authentication failed (${code}).`, code);
  }
  const stored = writeStore(fallback, r.tokens);
  // Load the real profile (e.g. the username when the user signed in with an email address).
  try {
    const me = await convexCall<{ username: string | null; name: string | null; email: string | null } | null>("query", "users:me", {}, r.tokens.accessToken);
    if (me) return writeStore({ username: me.username ?? fallback.username, name: me.name, email: me.email }, r.tokens);
  } catch {
    /* profile is cosmetic here; the session is valid */
  }
  return stored;
}

/** Sign in with a username or an email address. */
export async function signIn(identifier: string, password: string): Promise<StoredAuth> {
  const r = await convexCall<AuthResult>("mutation", "auth:signIn", { identifier: identifier.trim(), password });
  return finishAuth(r, { username: identifier.trim() });
}

export async function signUp(p: { name: string; username: string; email: string; password: string }): Promise<StoredAuth> {
  const r = await convexCall<AuthResult>("mutation", "auth:signUp", {
    name: p.name.trim(),
    username: p.username.trim(),
    email: p.email.trim(),
    password: p.password,
  });
  return finishAuth(r, { username: p.username.trim(), name: p.name.trim(), email: p.email.trim().toLowerCase() });
}

/** Re-read name/email after a profile change so the header stays current. */
export async function refreshProfile(): Promise<void> {
  const stored = readStore();
  if (!stored) return;
  const me = await convexQuery<{ username: string | null; name: string | null; email: string | null } | null>("users:me");
  if (me) writeStore({ username: me.username ?? stored.username, name: me.name, email: me.email }, stored);
}

let refreshing: Promise<StoredAuth | null> | null = null;

async function refresh(stored: StoredAuth): Promise<StoredAuth | null> {
  try {
    const r = await convexCall<{ kind?: string; status?: string; tokens?: AuthTokens }>("mutation", "auth:refreshSession", {
      refreshToken: stored.refreshToken,
    });
    if (r?.tokens) return writeStore({ username: stored.username, name: stored.name, email: stored.email }, r.tokens);
    clearAuth();
    return null;
  } catch (e) {
    if (e instanceof AuthError && e.code === "NETWORK_ERROR") throw e;
    clearAuth();
    return null;
  }
}

/** Returns a valid access token, refreshing it when close to expiry. null = signed out. */
export async function getAccessToken(forceRefresh = false): Promise<string | null> {
  const stored = readStore();
  if (!stored) return null;
  if (!forceRefresh && stored.accessExpiresAt - Date.now() > REFRESH_MARGIN_MS) return stored.accessToken;
  refreshing ??= refresh(stored).finally(() => {
    refreshing = null;
  });
  const next = await refreshing;
  return next?.accessToken ?? null;
}

export async function signOut(): Promise<void> {
  const stored = readStore();
  clearAuth();
  if (stored) {
    try {
      await convexCall("mutation", "auth:signOut", { refreshToken: stored.refreshToken });
    } catch {
      // Local sign-out already happened; the server session expires on its own.
    }
  }
}

/** Authenticated Convex query/mutation over HTTP (owner-scoped functions only). */
export async function convexQuery<T>(path: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new AuthError("Not signed in.", "UNAUTHENTICATED");
  return convexCall<T>("query", path, args, token);
}

export async function convexMutation<T>(path: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new AuthError("Not signed in.", "UNAUTHENTICATED");
  return convexCall<T>("mutation", path, args, token);
}

// ---- local UI preferences (non-sensitive) --------------------------------

const DEFAULT_PREFS: NoxisPrefs = { language: "en", privacyRedaction: true, externalAiDefault: false };

export function getPrefs(): NoxisPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(window.localStorage.getItem(PREFS_KEY) || "{}") as Partial<NoxisPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setPrefs(patch: Partial<NoxisPrefs>): NoxisPrefs {
  const next = { ...getPrefs(), ...patch };
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  return next;
}

// Another tab signed in, refreshed or signed out: let this tab's listeners re-check.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORE_KEY || e.key === null) window.dispatchEvent(new Event("noxis-auth"));
  });
}
