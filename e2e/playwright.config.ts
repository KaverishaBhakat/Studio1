import { defineConfig } from "@playwright/test";

// Runs against an already-started local stack (scripts/start-dev.sh):
//   NOXIS Web   E2E_WEB_URL  (default http://localhost:3000)
//   NOXIS Core  E2E_API_URL  (default http://127.0.0.1:8000)
// Uses synthetic accounts and reserved .test domains only. Never visits live malicious sites.
export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "results/results.json" }]],
  outputDir: "results/artifacts",
  use: {
    baseURL: process.env.E2E_WEB_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
