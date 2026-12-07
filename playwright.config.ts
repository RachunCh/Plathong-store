import { defineConfig, devices } from "@playwright/test";

// Browser tests: the real app (built like the live site) against throwaway
// services (tests/support/services.ts). Nothing here reads .env files or can
// reach a real database, login service or mail server.
const APP_URL = "http://127.0.0.1:3100";
const SERVICES = "http://127.0.0.1:54400";

export default defineConfig({
  testDir: "tests/e2e",
  // One worker: every test empties and refills the shared test database.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Phone-sized Safari engine (the one behind Chrome and Safari on iPhone):
    // only the tests tagged @mobile.
    { name: "mobile-safari", use: { ...devices["iPhone 14"] }, grep: /@mobile/ },
  ],
  webServer: [
    {
      command: "node --import tsx tests/support/services.ts",
      url: `${SERVICES}/_health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // Lets the test database shut down cleanly. Killed hard, PostgreSQL leaves a
      // shared-memory segment behind, and after about 30 runs the machine has none left.
      gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
    },
    {
      command: "npm run build && npx next start -p 3100 -H 127.0.0.1",
      url: `${APP_URL}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 600_000,
      // Every setting the app reads is given explicitly, so Next.js never falls
      // back to a developer's .env.local.
      env: {
        DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:54329/plathong_e2e?sslmode=disable",
        SUPABASE_URL: SERVICES,
        SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
        SUPABASE_SECRET_KEY: "test-secret-key",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: "2525",
        SMTP_USER: "",
        SMTP_PASSWORD: "",
        MAIL_FROM: "Plathong Asian Food <no-reply@x.test>",
      },
    },
  ],
});
