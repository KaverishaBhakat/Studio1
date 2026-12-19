import { expect, type Page } from "@playwright/test";

export const WEB = process.env.E2E_WEB_URL ?? "http://localhost:3000";
export const API = process.env.E2E_API_URL ?? "http://127.0.0.1:8000";

export function newUsername(prefix = "e2e") {
  return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}
export const PASSWORD = "e2e-Synthetic-Pass-2026";

export const SUSPICIOUS_TEXT =
  "Congratulations! You are selected for a Work From Home data entry job at a reputed IT company. " +
  "Salary Rs 45,000/month. To confirm your offer letter you must pay a refundable registration fee of Rs 2,499 " +
  "within 2 hours to UPI id hrdesk.jobs@okaxis. Do not share this offer with anyone. " +
  "Complete the form at http://careers-tcs-offer.test/apply today, the seat will be given to someone else.";

export const BENIGN_TEXT =
  "Hi team, reminder that the quarterly planning meeting moved to Thursday 3pm in room 4B. Agenda is in the shared folder.";

/** Sign up through the real login page (Convex Auth) and land in the app. */
export async function signUp(page: Page, username = newUsername()) {
  await page.goto("/login");
  await page.getByRole("button", { name: /No account\? Create one/ }).click();
  await page.locator('input[name="name"]').fill("E2E Synthetic User");
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(emailFor(username));
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="confirm"]').fill(PASSWORD);
  await page.getByRole("button", { name: /Create Account/ }).click();
  await page.waitForURL(/\/onboarding/);
  return username;
}

/** Reserved .test domain: never a real mailbox. */
export const emailFor = (username: string) => `${username}@noxis-e2e.test`;

/** Signs in with a username or an email address. */
export async function signIn(page: Page, username: string) {
  await page.goto("/login");
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: /Enter Command Center/ }).click();
  await page.waitForURL(/\/dashboard/);
}

export async function accessToken(page: Page): Promise<string> {
  const raw = await page.evaluate(() => localStorage.getItem("noxis_auth_v1"));
  expect(raw, "auth tokens in localStorage").toBeTruthy();
  return JSON.parse(raw!).accessToken ?? JSON.parse(raw!).token;
}
