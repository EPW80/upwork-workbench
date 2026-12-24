import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:3110",
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node --import tsx e2e/test-server.ts",
    gracefulShutdown: { signal: "SIGTERM", timeout: 8000 },
    wait: { stdout: /Ready in/ },
    reuseExistingServer: false,
    timeout: 45_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
