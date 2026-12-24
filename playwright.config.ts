import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";
import { existsSync } from "fs";
import { assertDevDatabase } from "./tests/e2e/dev-db-guard";

// @playwright/test is pinned to exactly 1.62.0 in package.json (not ^1.62.0) — 1.63
// dropped install support for Ubuntu 20.04, which one dev environment runs on. Bump
// deliberately, not via a routine `npm install`.
//
// Tests run against a shared dev Supabase project (see CLAUDE.md), not an isolated
// test DB — workers: 1 avoids cross-test races on shared lists. Each bug spec creates
// its own tree in the e2e-only zone "Z"; global-teardown removes them.
//
// The app is mobile-first, so the bug specs run on phone emulation: Pixel 7 (Chromium)
// and iPhone 14 (WebKit). The older specs target the desktop manager layout (tables).
const GEO = { latitude: 18.75, longitude: 98.95 };

// E2E_DB=local (npm run test:e2e:local) runs against the Supabase stack in Docker on this
// machine (npm run db:local, T-104) instead of the dev project: no network round trips, and no
// free-tier CPU throttling. It reads .env.e2e.local (written by db:local) — set here, before
// anything loads .env.local, and inherited by the workers, the teardown and the dev server
// (Next.js never overrides a variable that is already set). It also gets its own port and build
// folder, so a `npm run dev` on :3000 pointed at the dev project is never reused or disturbed.
const LOCAL = process.env.E2E_DB === "local";
if (LOCAL) {
  if (!existsSync(".env.e2e.local")) throw new Error("E2E_DB=local: run `npm run db:local` first.");
  process.env.ENV_FILE = ".env.e2e.local";
  config({ path: ".env.e2e.local", override: true, quiet: true });
}
const PORT = LOCAL ? 3100 : 3000;
const BASE_URL = `http://localhost:${PORT}`;
process.env.E2E_BASE_URL = BASE_URL; // read by global-setup's warm-up

// Before any server starts: the tests must point at the dev database (or the local stack),
// never prod.
assertDevDatabase();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    geolocation: GEO,
    permissions: ["geolocation"],
    timezoneId: "Asia/Bangkok",
  },
  // dev:test sets SKIP_VALIDATION=true — presence/timing checks can't pass without a
  // real phone at a real tree. Field/bounds checks still run (see lib/validation).
  webServer: {
    command: LOCAL ? "npm run dev:test -- --port 3100" : "npm run dev:test",
    env: LOCAL ? { NEXT_DIST_DIR: ".next-e2e" } : {},
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    // testMatch/testIgnore are matched against the full path, so exclude by filename suffix.
    { name: "desktop", testIgnore: /\/bug-[^/]*\.spec\.ts$/, use: { ...devices["Desktop Chrome"] } },
    { name: "pixel", testMatch: /\/bug-[^/]*\.spec\.ts$/, use: { ...devices["Pixel 7"] } },
    { name: "iphone", testMatch: /\/bug-[^/]*\.spec\.ts$/, use: { ...devices["iPhone 14"] } },
  ],
});
