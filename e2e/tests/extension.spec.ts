import { test, expect, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PASSWORD, WEB, newUsername, signUp } from "./helpers";

// NOXIS Shield loaded into real Chromium (MV3, unpacked). Requires a build whose dashboard URL is the
// web app under test: E2E_EXTENSION_DIR (default: extension/dist-e2e, see scripts/test-all.sh).
// Blocking tests use reserved .test domains only; no live malicious site is ever requested.
const EXT_DIR = path.resolve(process.env.E2E_EXTENSION_DIR ?? path.join(process.cwd(), "../extension/dist-e2e"));
const API = process.env.E2E_API_URL ?? "http://127.0.0.1:8000";

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let worker: Worker;
let extId = "";
let popup: Page;

type State = {
  account: { connected: boolean; sessionId?: string; lastError?: string };
  backendOnline: boolean;
  blocklist: string[];
  feed: Array<{ target: string; verdict: string; synthetic?: boolean }>;
  settings: { mode: string; backendUrl: string; dashboardUrl: string };
  dnr?: { personalRules: number; feedRules: number; lastError?: string };
};

async function send<T = unknown>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
  const res = await popup.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, ...(p as object) }), [type, payload] as const);
  if (res && typeof res === "object" && "error" in (res as object)) throw new Error(`${type}: ${(res as { error: string }).error}`);
  return res as T;
}

/** Navigate a fresh tab and report where it ended up (DNR redirects happen before any network request). */
async function navigate(url: string): Promise<string> {
  const tab = await context.newPage();
  await tab.goto(url, { waitUntil: "commit" }).catch(() => undefined);
  await tab.waitForTimeout(500);
  const final = tab.url();
  await tab.close();
  return final;
}

test.beforeAll(async () => {
  expect(fs.existsSync(path.join(EXT_DIR, "manifest.json")), `extension build at ${EXT_DIR}`).toBe(true);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "noxis-shield-e2e-"));
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extId = new URL(worker.url()).host;
  popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
});

test.afterAll(async () => {
  await context?.close();
});

test("S01 extension loads: MV3 service worker, popup renders, backend reachable", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  expect(manifest.manifest_version).toBe(3);
  await expect(popup.locator("button", { hasText: /^Connect Account$/ })).toBeVisible();
  const st = await send<State>("CHECK_BACKEND");
  expect(st.backendOnline).toBe(true);
  expect(st.account.connected).toBe(false);
  // No signing secret or long-lived credentials in the shipped bundle.
  const bundle = fs.readdirSync(EXT_DIR, { recursive: true }).filter((f) => String(f).endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(EXT_DIR, String(f)), "utf8")).join("\n");
  expect(bundle).not.toMatch(/INTERNAL_SIGNING_SECRET|EXTENSION_TOKEN_SECRET|AIza[0-9A-Za-z_-]{30,}/);
});

test("S02 unpaired extension: URL checks are refused, never reported safe", async () => {
  const entry = await send<{ verdict: string }>("SCAN_URL", { url: "https://example.test/", fresh: true });
  expect(entry.verdict).not.toBe("no_threat_detected");
  expect(["unknown", "suspicious"]).toContain(entry.verdict);
});

test("S03 secure pairing: popup -> dashboard approval (signed-in user) -> PKCE exchange", async () => {
  // A real user account, created through the web UI in this same browser profile.
  const signup = await context.newPage();
  const username = await signUp(signup, newUsername("e2eshield"));
  await signup.close();

  const [dash] = await Promise.all([
    context.waitForEvent("page", (p) => p.url().includes("/extension?pair=") || p.url().includes("/login")),
    popup.locator("button", { hasText: /^Connect Account$/ }).click(),
  ]);
  await dash.waitForLoadState();
  // The challenge travels in the URL; the verifier never leaves the extension.
  expect(dash.url()).toMatch(/\/extension\?pair=[A-Za-z0-9_-]{43}$/);
  await expect(dash.getByRole("button", { name: /Approve connection/ })).toBeVisible();
  await dash.getByRole("button", { name: /Approve connection/ }).click();
  await expect(dash.getByText(/[A-Z2-9]{4}-[A-Z2-9]{4}/).first()).toBeVisible();
  // The content-script bridge forwards the code to the service worker, which completes the exchange.
  await expect(dash.getByText("NOXIS Shield is connected to your account. You can close this tab.")).toBeVisible({ timeout: 15_000 });

  const st = await send<State>("GET_STATE");
  expect(st.account.connected).toBe(true);
  await popup.reload();
  await expect(popup.getByText(/Connected · session/)).toBeVisible();

  // The token lives in chrome.storage.session only, never in local storage.
  const local = await popup.evaluate(() => chrome.storage.local.get(null));
  expect(JSON.stringify(local)).not.toMatch(/fxe1\./);
  const session = await popup.evaluate(() => chrome.storage.session.get(null));
  expect(JSON.stringify(session)).toMatch(/fxe1\./);
  await dash.close();
  test.info().annotations.push({ type: "user", description: username });
});

test("S04 a forged pairing message from a web page is ignored", async () => {
  const page = await context.newPage();
  await page.goto(`${WEB}/login`);
  const result = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        window.addEventListener("message", (e) => {
          if (e.data?.type === "NOXIS_PAIRING_RESULT") resolve(JSON.stringify(e.data));
        });
        window.postMessage({ type: "NOXIS_PAIRING_CODE", pairingCode: "ABCD-EFGH", challenge: "x".repeat(43) }, window.location.origin);
        setTimeout(() => resolve("no-result"), 3000);
      }),
  );
  expect(result).not.toMatch(/"ok":true/);
  await page.close();
  expect((await send<State>("GET_STATE")).account.connected).toBe(true);
});

test("S05 scan: Safe Browsing fixture is malicious, google.com is not-flagged (not 'safe')", async () => {
  const bad = await send<{ verdict: string; source: string }>("SCAN_URL", { url: "http://malware.testing.google.test/testing/malware/", fresh: true });
  expect(bad.verdict).toBe("malicious");
  const ok = await send<{ verdict: string }>("SCAN_URL", { url: "https://www.google.com/", fresh: true });
  expect(ok.verdict).toBe("no_threat_detected");
  const priv = await send<{ verdict: string }>("SCAN_URL", { url: "http://192.168.1.1/admin", fresh: true });
  expect(priv.verdict).toBe("unknown");
});

test("S05b deep scan: server-side page analysis dashboard (Google's harmless Safe Browsing test page, example.com)", async () => {
  // NOXIS Core fetches these pages on the server; the browser under test never loads them.
  const scanner = await context.newPage();
  await scanner.goto(`chrome-extension://${extId}/scanner.html?auto=1&url=${encodeURIComponent("http://testsafebrowsing.appspot.com/s/phishing.html")}`);
  await expect(scanner.getByTestId("deep-verdict")).toHaveText(/DANGEROUS/, { timeout: 90_000 });
  await expect(scanner.getByTestId("deep-verdict-text")).toContainText("Do not visit");
  await expect(scanner.getByText("RISK BY CATEGORY")).toBeVisible();

  await scanner.getByLabel("Website address").fill("example.com");
  await scanner.getByRole("button", { name: /Deep scan website/ }).click();
  await expect(scanner.getByTestId("deep-verdict")).toHaveText(/LIKELY SAFE|CAUTION/, { timeout: 90_000 });
  await expect(scanner.getByText("CONNECTION & CERTIFICATE")).toBeVisible();
  await expect(scanner.getByText("Valid certificate")).toBeVisible();
  await scanner.setViewportSize({ width: 1100, height: 2400 });
  await scanner.screenshot({ path: "results/deep-scan-dashboard.png" });

  const report = await send<{ verdict: string; categories: unknown[]; page: unknown }>("DEEP_SCAN_URL", { url: "http://127.0.0.1:8000/health" }).catch((e: Error) => e);
  if (!(report instanceof Error)) expect(report.page).toBeNull(); // internal targets are never fetched
  await scanner.close();
});

test("S05c message analysis in the scanner returns the investigation result inline", async () => {
  const scanner = await context.newPage();
  await scanner.goto(`chrome-extension://${extId}/scanner.html`);
  await scanner.getByRole("tab", { name: "MESSAGE / TEXT" }).click();
  await scanner.getByLabel("Message text").fill(
    "URGENT: Your SBI account will be blocked within 24 hours. Update KYC now at http://sbi-kyc-update.test/verify and share the OTP to avoid suspension."
  );
  await scanner.getByRole("button", { name: /Analyse message/ }).click();
  await expect(scanner.getByTestId("text-risk-band")).toHaveText(/(MODERATE|HIGH|CRITICAL) RISK/, { timeout: 150_000 });
  await scanner.close();
});

test("S06 manual block uses a real DNR redirect; unblock restores navigation", async () => {
  const domain = "noxis-blocked-demo.test";
  await send("BLOCK_DOMAIN", { domain });
  type Rule = { id: number; action: { type: string }; condition: { requestDomains?: string[] } };
  const { dynamic } = await send<{ dynamic: Rule[]; session: Rule[] }>("GET_DNR_RULES");
  const rule = dynamic.find((r) => r.condition.requestDomains?.includes(domain));
  expect(rule?.action.type).toBe("redirect");

  const landed = await navigate(`http://${domain}/login`);
  expect(landed).toContain(`chrome-extension://${extId}/warning.html`);
  expect(landed).toContain(`domain=${domain}`);
  const sub = await navigate(`http://shop.${domain}/`);
  expect(sub).toContain("/warning.html");

  const warn = await context.newPage();
  await warn.goto(landed);
  await expect(warn.getByText("Your blocklist (browser DNR rule)")).toBeVisible();
  await warn.close();

  await send("UNBLOCK_DOMAIN", { domain });
  const after = await navigate(`http://${domain}/login`);
  expect(after).not.toContain("/warning.html");
});

test("S07 Automatic mode enforces only reviewed VERIFIED_MALICIOUS feed indicators", async () => {
  await send("SET_MODE", { mode: "automatic" });
  const sync = await send<{ ok: boolean; count?: number; error?: string }>("SYNC_FEED");
  expect(sync.ok, sync.error).toBe(true);
  const st = await send<State>("GET_STATE");
  expect(st.dnr?.feedRules ?? 0).toBeGreaterThan(0);
  const approved = st.feed.find((i) => i.target === "careers-tcs-offer.test");
  expect(approved?.verdict).toBe("VERIFIED_MALICIOUS");
  expect(approved?.synthetic).toBe(true);
  expect(st.feed.some((i) => i.target === "parcel-indiapost.test")).toBe(false); // pending review: never shipped

  const landed = await navigate("http://careers-tcs-offer.test/apply");
  expect(landed).toContain("/warning.html");
  expect(landed).toContain("source=feed");

  // Smart mode keeps feed indicators advisory: no automatic block.
  await send("SET_MODE", { mode: "smart" });
  const smart = await navigate("http://careers-tcs-offer.test/apply");
  expect(smart).not.toContain("/warning.html");
});

test("S08 Full Investigation opens the dashboard investigation for the signed-in user", async () => {
  const [tab] = await Promise.all([
    context.waitForEvent("page", (p) => p.url().includes("/investigation/")),
    send("CREATE_INVESTIGATION", { text: "http://careers-tcs-offer.test/apply", inputType: "url" }),
  ]);
  await tab.waitForLoadState();
  await expect(tab.getByTestId("scan-status")).toHaveText(/COMPLETED|PARTIAL/, { timeout: 90_000 });
  await tab.close();
});

test("S09 disconnect revokes the device session server-side", async () => {
  const before = await send<State>("GET_STATE");
  const token = await popup.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    const raw = JSON.stringify(all).match(/fxe1\.[A-Za-z0-9._-]+/);
    return raw ? raw[0] : "";
  });
  expect(token).not.toBe("");
  await send("DISCONNECT_ACCOUNT");
  const after = await send<State>("GET_STATE");
  expect(after.account.connected).toBe(false);
  expect(before.account.sessionId).toBeTruthy();
  // The old token is rejected by NOXIS Core after revocation.
  const res = await fetch(`${API}/v1/url/check`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ url: "https://example.test/", requestId: "e2e-revoked-check" }),
  });
  expect(res.status).toBe(401);
  void PASSWORD;
});

test("S10 backend outage: blocks keep working offline, checks are unavailable (not safe), recovery", async () => {
  const domain = "noxis-offline-demo.test";
  await send("BLOCK_DOMAIN", { domain });
  const original = (await send<State>("GET_STATE")).settings.backendUrl;
  // Point the extension at a closed port: identical to NOXIS Core being down from the browser's view.
  await send("UPDATE_SETTINGS", { patch: { backendUrl: "http://127.0.0.1:8999" } });
  const off = await send<State>("CHECK_BACKEND");
  expect(off.backendOnline).toBe(false);
  const v = await send<{ verdict: string }>("SCAN_URL", { url: "https://example.test/", fresh: true });
  expect(v.verdict).not.toBe("no_threat_detected");
  expect(await navigate(`http://${domain}/`)).toContain("/warning.html");

  await send("UPDATE_SETTINGS", { patch: { backendUrl: original } });
  const on = await send<State>("CHECK_BACKEND");
  expect(on.backendOnline).toBe(true);
  // Changing backends never forwards the old token; the user re-pairs.
  expect(on.account.connected).toBe(false);
  await send("UNBLOCK_DOMAIN", { domain });
});
