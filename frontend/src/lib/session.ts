"use client";

export interface NoxisSession {
  username: string;
  token?: string;
  language: "en" | "hi" | "bn";
  privacyRedaction: boolean;
}

const SESSION_KEY = "noxis_session_v1";

export function getSession(): NoxisSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as NoxisSession) : null;
  } catch {
    return null;
  }
}

export function setSession(session: NoxisSession): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(SESSION_KEY);
}
