/**
 * NOXIS Shield content script.
 *
 * 1. Smart link inspection: when enabled (Smart/Automatic modes), a plain left-click on an
 *    external http(s) link is checked by the background worker before navigating. Only links
 *    with evidence-backed BLOCK/WARN verdicts are stopped; unknown or failed checks continue.
 *    This covers clicked links only — not typed URLs, redirects, or navigation by other apps.
 * 2. Account pairing: on the NOXIS dashboard origin only, forwards the one-time pairing code
 *    posted by the pairing page to the background worker (which verifies the PKCE challenge).
 */
import type { ReputationEntry } from "../shared/types";

const LOOKUP_TIMEOUT_MS = 3000;
let policy: { enabled: boolean } | null = null;

function refreshPolicy(): void {
  try {
    chrome.runtime.sendMessage({ type: "GET_LINK_POLICY" }, (res?: { enabled?: boolean }) => {
      if (chrome.runtime.lastError) return;
      policy = { enabled: Boolean(res?.enabled) };
    });
  } catch {
    policy = { enabled: false };
  }
}
refreshPolicy();
chrome.storage?.onChanged?.addListener(() => refreshPolicy());

function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function navigate(anchor: HTMLAnchorElement, href: string): void {
  const target = (anchor.getAttribute("target") || "").toLowerCase();
  if (target && target !== "_self") window.open(href, target === "_blank" ? "_blank" : target, "noopener");
  else window.location.assign(href);
}

document.addEventListener(
  "click",
  (event) => {
    if (!policy?.enabled) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute("download")) return;
    const href = anchor.href;
    if (!isHttpUrl(href) || anchor.origin === window.location.origin) return;

    event.preventDefault();
    event.stopPropagation();
    let done = false;
    const fallback = window.setTimeout(() => {
      // Check took too long: continue (a slow check is never treated as a block or as "safe").
      if (!done) {
        done = true;
        navigate(anchor, href);
      }
    }, LOOKUP_TIMEOUT_MS);

    chrome.runtime.sendMessage({ type: "CHECK_LINK", url: href }, (response?: { intercept?: boolean; entry?: ReputationEntry }) => {
      if (done) return;
      done = true;
      window.clearTimeout(fallback);
      if (chrome.runtime.lastError || !response?.intercept || !response.entry) {
        navigate(anchor, href);
        return;
      }
      // Only the URL and domain travel in the query string; the warning page reads the reason from extension state.
      const warningUrl = chrome.runtime.getURL(
        `warning.html?url=${encodeURIComponent(href)}&domain=${encodeURIComponent(response.entry.domain)}&source=link`
      );
      window.location.assign(warningUrl);
    });
  },
  true
);

// ---------------------------------------------------------------- pairing bridge (dashboard origin only)

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data as { type?: string; pairingCode?: string; challenge?: string } | null;
  if (!data || data.type !== "NOXIS_PAIRING_CODE" || typeof data.pairingCode !== "string" || typeof data.challenge !== "string") return;
  // The background worker re-checks that this origin is the configured dashboard and that the
  // challenge matches the pairing it started; otherwise the message is ignored.
  chrome.runtime.sendMessage({ type: "PAIRING_CODE_RECEIVED", pairingCode: data.pairingCode, challenge: data.challenge }, (res?: { error?: string }) => {
    if (chrome.runtime.lastError) return;
    window.postMessage({ type: "NOXIS_PAIRING_RESULT", ok: !res?.error, error: res?.error ?? null }, window.location.origin);
  });
});
