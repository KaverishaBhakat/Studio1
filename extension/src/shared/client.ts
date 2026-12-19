/** Extension-page helpers. All state lives in the background service worker. */

const hasChromeRuntime = typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);

export class ExtensionContextError extends Error {}

export async function sendBgMessage<T = unknown>(type: string, payload?: Record<string, unknown>): Promise<T> {
  if (!hasChromeRuntime) {
    // No fake data outside the extension: pages must be opened from the installed extension.
    throw new ExtensionContextError("Open this page from the installed NOXIS Shield extension.");
  }
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (response) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      if (response && typeof response === "object" && "error" in response && Object.keys(response).length === 1) {
        reject(new Error(String((response as { error: unknown }).error)));
        return;
      }
      resolve(response as T);
    });
  });
}

export async function getActiveTabInfo(): Promise<{ url: string; domain: string; tabId?: number }> {
  if (typeof chrome !== "undefined" && chrome.tabs?.query) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ?? "";
    return { url, domain: extractDomain(url), tabId: tab?.id };
  }
  return { url: "", domain: "" };
}

export function extractDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.toLowerCase().replace(/^www\./, "");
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

export function openUrl(url: string): void {
  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
    void chrome.tabs.create({ url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function formatTime(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  return d.toTimeString().slice(0, 8);
}

export function formatAgo(ms?: number): string {
  if (!ms) return "never";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString();
}
