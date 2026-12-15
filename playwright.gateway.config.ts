import { defineConfig } from "@playwright/test";

// Google sign-in, the Buy-now QR popup and the wrong-player-ID block, against local stand-ins for
// Google, APINepal and Botuwa's name lookup
// (tests/e2e-gateway/mock-services.mjs). Stop the normal dev server first: this starts its own.
//   npx playwright test -c playwright.gateway.config.ts --trace off
const PORT = 3100;
const MOCK = "http://localhost:3999";
export default defineConfig({
  testDir: "tests/e2e-gateway",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  webServer: [
    { command: "node tests/e2e-gateway/mock-services.mjs", url: `${MOCK}/health`, reuseExistingServer: false },
    {
      command: `npx next dev -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        APP_URL: `http://localhost:${PORT}`,
        APINEPAL_SECRET_KEY: "sk_test_e2e_gateway",
        APINEPAL_BASE_URL: MOCK,
        GOOGLE_CLIENT_ID: "e2e-client.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-secret",
        GOOGLE_AUTH_URL: `${MOCK}/google/authorize`,
        GOOGLE_TOKEN_URL: `${MOCK}/google/token`,
        BOTUWA_API_KEY: "mk_test_e2e_gateway",
        BOTUWA_BASE_URL: `${MOCK}/botuwa/api/v1`,
      },
    },
  ],
});
