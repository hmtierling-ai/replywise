import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl, e2eRedisUrl } from "./e2e/test-env";

// e2e uses replywise_test, like `pnpm test:int` (which truncates it): never run both at once.
const databaseUrl = e2eDatabaseUrl();
const redisUrl = e2eRedisUrl();
// Opt-in: E2E_SKIP_BUILD=1 starts the existing production build (run `pnpm build` yourself
// first). CI builds in an earlier step, so it never builds here either.
const skipBuild = Boolean(process.env.CI) || process.env.E2E_SKIP_BUILD === "1";

export default defineConfig({
  testDir: "./e2e",
  // Only Playwright specs; e2e/*.test.ts are Vitest unit tests (e.g. test-env.test.ts).
  testMatch: /\.spec\.ts$/,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /responsive\.spec\.ts/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /(responsive|reading-pane|design-system)\.spec\.ts/,
    },
  ],
  webServer: {
    // Before the server starts, the command creates (when missing) and migrates replywise_test
    // (spec M7a §6), then flushes Redis db 1: no worker runs during e2e, so enqueued jobs would
    // pile up across runs (flush-redis.ts refuses any index but 1). Both steps are idempotent.
    // Always test a production build: `next dev` compiles routes on demand, which made
    // first navigations take >5s and tests flaky.
    command: [
      "pnpm --filter @replywise/db e2e:prepare",
      // packages/db provides tsx; the script resolves @replywise/queue from apps/web.
      "pnpm --filter @replywise/db exec tsx ../../apps/web/e2e/flush-redis.ts",
      ...(skipBuild ? [] : ["pnpm build"]),
      "pnpm start",
    ].join(" && "),
    url: "http://localhost:3000/sign-in",
    // Never test a server someone left on :3000: it may run old code against the dev database.
    reuseExistingServer: false,
    // A local `next build` takes about 15 minutes on an 8 GB machine.
    timeout: process.env.CI ? 180_000 : 1_200_000,
    env: {
      ...(process.env as Record<string, string>),
      // e2e data never reaches the dev database or the dev worker's Redis (spec M7a §6).
      // dotenv-cli in `pnpm start` does not override variables that are already set.
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      // Read only by `@replywise/db e2e:prepare` and e2e/flush-redis.ts.
      E2E_DATABASE_URL: databaseUrl,
      E2E_REDIS_URL: redisUrl,
      // The e2e client sends its address in this header (helpers.ts assignUniqueClientIp).
      CLIENT_IP_HEADER: "x-e2e-client-ip",
      // Outlook stays unconfigured in e2e so the disabled-button explanation is tested.
      OUTLOOK_CLIENT_ID: "",
      OUTLOOK_CLIENT_SECRET: "",
      GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID || "e2e-gmail-client-id",
      GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET || "e2e-gmail-client-secret",
      E2E_FAKE_GMAIL_URL: process.env.E2E_FAKE_GMAIL_URL || "http://127.0.0.1:4010",
    },
  },
});
