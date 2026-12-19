import { ReputationEntry } from "../shared/types";

function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

document.addEventListener(
  "click",
  (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;

    const href = anchor.href;
    if (!isHttpUrl(href)) return;

    // Only intercept external links or suspicious URLs without blocking same-origin normal clicks
    if (anchor.origin === window.location.origin) return;

    event.preventDefault();

    chrome.runtime.sendMessage(
      { type: "CHECK_LINK", url: href },
      (response?: { intercept?: boolean; entry?: ReputationEntry }) => {
        if (chrome.runtime.lastError || !response?.intercept || !response.entry) {
          window.location.assign(href);
          return;
        }

        const warningUrl = chrome.runtime.getURL(
          `warning.html?url=${encodeURIComponent(href)}&domain=${encodeURIComponent(
            response.entry.domain
          )}&verdict=${encodeURIComponent(
            response.entry.verdict
          )}&source=${encodeURIComponent(
            response.entry.source
          )}&reason=${encodeURIComponent(response.entry.reason)}`
        );
        window.location.assign(warningUrl);
      }
    );
  },
  true
);
