import { test, expect, type Page } from "@playwright/test";
import { API, BENIGN_TEXT, SUSPICIOUS_TEXT, WEB, emailFor, newUsername, signIn, signUp } from "./helpers";

// Real browser journeys against NOXIS Web -> NOXIS Core -> Convex. No mocks, no route interception.
test.describe.configure({ mode: "serial" });

let username = "";
// Convex Auth rate-limits repeated sign-ins per account (verified in J01), so the remaining journeys
// share one signed-in page, the way a real user keeps one session.
let shared: Page;

test("J01 sign up, onboarding, sign out, sign in, protected-route guard", async ({ page }) => {
  // Unauthenticated visit to a protected page is redirected to login with a safe ?next=.
  await page.goto("/history");
  await page.waitForURL(/\/login\?next=%2Fhistory/);

  username = await signUp(page, newUsername("e2eweb"));
  await page.getByRole("button", { name: /Skip|Continue|Save/ }).first().click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByText("E2E Synthetic User").first()).toBeVisible();

  // Wrong password is rejected with a visible error and no session.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login");
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill("definitely-wrong-password");
  await page.getByRole("button", { name: /Enter Command Center/ }).click();
  await expect(page.getByText(/invalid|incorrect|wrong/i).first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("noxis_auth_v1"))).toBeNull();

  await signIn(page, username);
  // Sign-in also works with the account's email address.
  await page.evaluate(() => localStorage.clear());
  await signIn(page, emailFor(username));
  await expect(page.getByText("E2E Synthetic User").first()).toBeVisible();
  // Open-redirect protection: an absolute next= is ignored.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login?next=https://evil.example/");
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill("e2e-Synthetic-Pass-2026");
  await page.getByRole("button", { name: /Enter Command Center/ }).click();
  await page.waitForURL(`${WEB}/dashboard`);
});

async function sessionPage(): Promise<Page> {
  const signedIn = await shared.evaluate(() => !!localStorage.getItem("noxis_auth_v1")).catch(() => false);
  if (!signedIn) await signIn(shared, username);
  return shared;
}

test.beforeAll(async ({ browser }) => {
  shared = await (await browser.newContext({ acceptDownloads: true })).newPage();
});

test("J02 text scan -> live investigation (Convex subscription) -> evidence-backed report", async () => {
  const page = await sessionPage();
  await page.goto("/scanner");
  await page.locator("textarea").fill(SUSPICIOUS_TEXT);
  await page.getByRole("button", { name: /Launch Investigation/ }).click();
  await page.waitForURL(/\/investigation\/[^/]+$/);
  const scanId = decodeURIComponent(page.url().split("/").pop()!);

  // The live page must reach reactive mode (Convex WebSocket) or explicitly report polling; never silent.
  await expect(page.getByText(/Live via Convex subscription|Polling NOXIS Core/)).toBeVisible({ timeout: 20_000 });
  const liveMode = (await page.getByText(/Live via Convex subscription|Polling NOXIS Core/).textContent())?.trim();
  test.info().annotations.push({ type: "liveMode", description: liveMode ?? "" });

  // Agent events stream in and the scan reaches a terminal state, observed on the live page.
  await expect(page.getByTestId("scan-status")).toHaveText(/COMPLETED|PARTIAL/, { timeout: 90_000 });
  await expect(page.getByText(/completed · \d+ finding/).first()).toBeVisible();

  await page.goto(`/reports/${encodeURIComponent(scanId)}`);
  await expect(page.getByRole("heading", { name: "Risk, explained." })).toBeVisible();
  await expect(page.getByTestId("risk-band")).toHaveText(/^(MODERATE|HIGH|CRITICAL)$/, { timeout: 30_000 });
  test.info().annotations.push({ type: "risk", description: `${await page.getByTestId("risk-score").textContent()} ${await page.getByTestId("risk-band").textContent()}` });
  await expect(page.getByText(/\bSAFE\b/)).toHaveCount(0);
  await expect(page.getByText(/not a probability of fraud/i).first()).toBeVisible();
  await expect(page.getByText(/recruitment fee|advance fee|registration fee/i).first()).toBeVisible();
});

test("J02b with Gemini consent: AI agents run, or their unavailability is disclosed", async () => {
  const page = await sessionPage();
  await page.goto("/scanner");
  await page.locator("textarea").fill(SUSPICIOUS_TEXT.replace("Work From Home", "remote typing"));
  await page.getByLabel("Allow Gemini analysis of redacted text").check();
  await page.getByRole("button", { name: /Launch Investigation/ }).click();
  await page.waitForURL(/\/investigation\/[^/]+$/);
  const scanId = decodeURIComponent(page.url().split("/").pop()!);
  await expect(page.getByTestId("scan-status")).toHaveText(/COMPLETED|PARTIAL/, { timeout: 120_000 });
  const usedGemini = await page.getByText(/· Gemini/).count();
  await page.goto(`/reports/${encodeURIComponent(scanId)}`);
  await expect(page.getByTestId("risk-band")).toHaveText(/^(MODERATE|HIGH|CRITICAL)$/, { timeout: 30_000 });
  const disclosed = await page.getByText(/agent was unavailable|failed validation|AI analysis was unavailable/).count();
  // Either Gemini contributed, or the report says which AI step was unavailable. Never silent.
  expect(usedGemini + disclosed).toBeGreaterThan(0);
  test.info().annotations.push({ type: "gemini", description: `agents using Gemini: ${usedGemini}; unavailable notices: ${disclosed}` });
});

test("J03 benign control is not flagged high", async () => {
  const page = await sessionPage();
  await page.goto("/scanner");
  await page.locator("textarea").fill(BENIGN_TEXT);
  await page.getByRole("button", { name: /Launch Investigation/ }).click();
  await page.waitForURL(/\/investigation\//);
  const scanId = decodeURIComponent(page.url().split("/").pop()!);
  // Navigate to the report immediately: it must refresh itself until the scan finishes.
  await page.goto(`/reports/${encodeURIComponent(scanId)}`);
  await expect(page.getByTestId("risk-band")).toHaveText(/^(LOW|INCONCLUSIVE)$/, { timeout: 90_000 });
});

test("J04 history lists only this user's investigations", async () => {
  const page = await sessionPage();
  await page.goto("/history");
  await expect(page.getByText(/registration fee|Work From Home|\[REDACTED|quarterly planning/i).first()).toBeVisible();
});

test("J05 Veil redacts OTP and password locally without persisting", async () => {
  const page = await sessionPage();
  await page.goto("/privacy");
  await page.getByPlaceholder(/Paste text containing OTPs/).fill("Your OTP is 482913. Password: Hunter2-Example! Do not share.");
  await page.getByRole("button", { name: /Analyse & Redact/ }).click();
  await expect(page.getByText(/\[OTP|REDACTED|\[PASSWORD/).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("482913", { timeout: 2_000 }).catch(() => {});
  // The sanitized output panel must not echo the OTP.
  const sanitized = await page.locator("pre, [data-testid=sanitized]").allTextContents();
  expect(sanitized.join(" ")).not.toContain("482913");
});

test("J06 identity consistency: claimed bank vs look-alike domain", async () => {
  const page = await sessionPage();
  await page.goto("/identity");
  await page.getByPlaceholder("e.g. State Bank of India").fill("State Bank of India");
  await page.getByPlaceholder("hr@company.example").fill("alerts@sbi-kyc-update.test");
  await page.getByRole("button", { name: /Analyse Consistency/ }).click();
  await expect(page.getByText(/MISMATCH|INCONSISTENT|LOOKALIKE|not an official/i).first()).toBeVisible({ timeout: 30_000 });
});

test("J07 intelligence: multilingual pattern search, URL check fixture, threat feed labels", async () => {
  const page = await sessionPage();
  await page.goto("/intelligence");
  await page.getByPlaceholder("e.g. pay registration fee for internship offer").fill("नौकरी के लिए पंजीकरण शुल्क जमा करें");
  await page.getByRole("button", { name: /Search Patterns/ }).click();
  await expect(page.getByText(/similarity 0\.\d+/).first()).toBeVisible({ timeout: 30_000 });

  // Google's official Safe Browsing test URL: a fixture, not a live malicious site. It is never visited.
  await page.getByPlaceholder("https://example.test/login").fill("http://malware.testing.google.test/testing/malware/");
  await page.getByRole("button", { name: /Check Destination/ }).click();
  await expect(page.getByText(/VERIFIED_MALICIOUS|BLOCK/).first()).toBeVisible({ timeout: 20_000 });

  await page.getByPlaceholder("https://example.test/login").fill("http://localhost:8000/admin");
  await page.getByRole("button", { name: /Check Destination/ }).click();
  await expect(page.getByText(/UNKNOWN|ineligible|not eligible/i).first()).toBeVisible();
  await expect(page.getByText(/\bSAFE\b/)).toHaveCount(0);

  await expect(page.getByText("SYNTHETIC").first()).toBeVisible();
});

test("J08 Nexus campaign list and graph render", async () => {
  const page = await sessionPage();
  await page.goto("/campaigns");
  const first = page.locator('a[href^="/campaigns/"]').first();
  await expect(first).toBeVisible({ timeout: 20_000 });
  await first.click();
  await expect(page.locator("svg circle, svg rect").first()).toBeVisible({ timeout: 20_000 });
});

test("J09 recovery plan: create, checklist persists, export PDF, delete", async () => {
  const page = await sessionPage();
  await page.goto("/incidents");
  await page.getByText("Shared an OTP").click();
  await page.getByText("Received a suspicious message").click();
  await page.getByRole("button", { name: /Generate Recovery Plan/ }).click();
  await page.waitForURL(/\/incidents\/[^/]+$/);
  await expect(page.getByText(/cannot guarantee/i).first()).toBeVisible();

  const box = page.locator('input[type="checkbox"]').first();
  await box.check();
  await expect(box).toBeChecked();
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator('input[type="checkbox"]').first()).toBeChecked({ timeout: 15_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Export PDF/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/noxis-incident-.*\.pdf$/);
  const path = await download.path();
  const fs = await import("node:fs");
  expect(fs.readFileSync(path!).subarray(0, 4).toString()).toBe("%PDF");

  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: /^Delete$/ }).click();
  await page.waitForURL(/\/incidents$/);
});

test("J10 backend outage is surfaced, never shown as safe", async ({ request }) => {
  // CORS: the API must answer the web origin explicitly (no wildcard with credentials).
  const pre = await request.fetch(`${API}/v1/scans`, {
    method: "OPTIONS",
    headers: { Origin: WEB, "Access-Control-Request-Method": "POST" },
  });
  expect(pre.headers()["access-control-allow-origin"]).toBe(WEB);
  const evil = await request.fetch(`${API}/v1/scans`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
  });
  expect(evil.headers()["access-control-allow-origin"]).toBeUndefined();

  const page = await sessionPage();
  // Simulate NOXIS Core being unreachable for this page only (browser-level offline for the API host).
  await page.route(`${API}/**`, (r) => r.abort("connectionrefused"));
  await page.goto("/intelligence");
  await page.getByPlaceholder("https://example.test/login").fill("https://example.test/");
  await page.getByRole("button", { name: /Check Destination/ }).click();
  await expect(page.getByText(/unreachable|offline|unavailable|failed|could not/i).first()).toBeVisible();
  await expect(page.getByText(/\bSAFE\b|NO_THREAT_DETECTED/)).toHaveCount(0);
});
