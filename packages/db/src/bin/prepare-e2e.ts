import { ensureDatabase, runMigrations } from "../migrate";

// Creates the e2e database when missing and migrates it (spec M7a §6). apps/web/playwright.config.ts
// runs this in its webServer command, before the server starts, and passes E2E_DATABASE_URL
// (derived in apps/web/e2e/test-env.ts). Idempotent. Never prints the URL: it holds a password.
const url = process.env.E2E_DATABASE_URL;
if (!url) {
  console.error("E2E_DATABASE_URL is not set");
  process.exit(1);
}
const created = await ensureDatabase(url);
await runMigrations(url);
console.log(created ? "e2e database created and migrated" : "e2e database migrated");
