# M7b Railway Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Replywise deployable to Railway (web + worker + Postgres + Redis) with migrations in pre-deploy, a health check, private-network Redis, and an owner setup guide.

**Architecture:** Railway builds each service from GitHub with its own Dockerfile and `railway.json`. A self-contained migration bundle (`packages/db/dist/migrate.mjs`) ships in both images and runs as each service's pre-deploy command, serialised by a Postgres advisory lock. The web app exposes `GET /api/health`; Redis connections use `family: 0` for Railway's private DNS.

**Tech Stack:** pnpm 11 + Turborepo, TypeScript strict, Next.js 16 (cacheComponents, standalone output), tsup 9, Drizzle 0.45 + postgres.js, BullMQ/ioredis, Vitest, Docker, GitHub Actions, Railway.

**Spec:** `docs/superpowers/specs/2026-12-08-m7b-railway-deploy-design.md`

## Global Constraints

- Commit as the configured identity (hmtierling@gmail.com); conventional commit messages ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Keep every file UTF-8 (ASCII where possible); `pnpm lint` must report no "internal Biome error".
- Never add `minimumReleaseAgeExclude`; new devDependencies must use a version already in `pnpm-lock.yaml` (tsup `^9.0.0`, as in `apps/worker`).
- Never read `.env` or print secret values; never commit secrets. The untracked `google API credentials.txt` must never be read or committed.
- Migrations are forward-only and expand-only (spec §2); this milestone adds no migration.
- The migration bundle path inside both images is `/app/db/dist/migrate.mjs` with migrations at `/app/db/migrations`; the pre-deploy command is `node /app/db/dist/migrate.mjs`.
- Health route: `GET /api/health` → `200`, body `{"ok":true}`, header `Cache-Control: no-store`, no database or Redis import.
- `CLIENT_IP_HEADER` value for Railway: `x-real-ip`.
- Do not run `next build`, `docker build` or e2e inside implementer tasks (8 GB machine); the controller runs them.

---

### Task 1: Migration bundle and advisory lock

**Files:**
- Modify: `packages/db/src/migrate.ts`
- Create: `packages/db/tsup.config.ts`
- Modify: `packages/db/package.json` (add `build` script, `tsup` devDependency)
- Modify: `apps/worker/tsup.config.ts` (drop the `migrate` entry)
- Test: `packages/db/src/migrate.int.test.ts` (add a concurrency test)

**Interfaces:**
- Produces: `runMigrations(url: string, folder?: string): Promise<void>` (unchanged signature, now serialised by `MIGRATION_LOCK_KEY`); exported `MIGRATION_LOCK_KEY: number`; build output `packages/db/dist/migrate.mjs` (self-contained, resolves `../migrations` relative to itself).

- [ ] **Step 1: Write the failing concurrency test** — append to `packages/db/src/migrate.int.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { MIGRATIONS_FOLDER, runMigrations } from "./migrate";

const CONCURRENT = "replywise_m7b_concurrent";

describe("runMigrations", () => {
  it("serialises concurrent runs so each migration is applied once", async () => {
    const target = new URL(TEST_DATABASE_URL);
    target.pathname = `/${CONCURRENT}`;
    const admin = new URL(TEST_DATABASE_URL);
    admin.pathname = "/postgres";
    const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
    try {
      await sql.unsafe(`drop database if exists "${CONCURRENT}"`);
      await sql.unsafe(`create database "${CONCURRENT}"`);
      await Promise.all([
        runMigrations(target.toString()),
        runMigrations(target.toString()),
        runMigrations(target.toString()),
      ]);
      const journal = JSON.parse(
        readFileSync(`${MIGRATIONS_FOLDER}/meta/_journal.json`, "utf8"),
      ) as { entries: unknown[] };
      const db = postgres(target.toString(), { max: 1, onnotice: () => undefined });
      try {
        const rows = await db`select count(*)::int as n from drizzle.__drizzle_migrations`;
        expect(rows[0]?.n).toBe(journal.entries.length);
      } finally {
        await db.end();
      }
    } finally {
      await sql.unsafe(`drop database if exists "${CONCURRENT}" with (force)`);
      await sql.end();
    }
  });
});
```

Merge the new imports into the file's existing import lines (`ensureDatabase` stays).

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm --filter @replywise/db test:int -- migrate.int.test.ts`
Expected: FAIL (a duplicate-object/unique-violation error from the racing `create schema/table`, or a migration count above the journal length). If it passes three times in a row without the lock, record that in the report (the race is timing-dependent) and continue; the lock is still required by the spec.

- [ ] **Step 3: Add the lock** — in `packages/db/src/migrate.ts`:

```ts
/** pg_advisory_lock key shared by every process that runs migrations (spec M7b §1.4). */
export const MIGRATION_LOCK_KEY = 720_261_208;

export async function runMigrations(
  url: string,
  folder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  // Session-level lock on its own connection: web and worker pre-deploys may start together.
  const lock = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await lock`select pg_advisory_lock(${MIGRATION_LOCK_KEY}::bigint)`;
    const { db, close } = createDb(url, { max: 1 });
    try {
      await migrate(db, { migrationsFolder: folder });
    } finally {
      await close();
    }
  } finally {
    await lock`select pg_advisory_unlock(${MIGRATION_LOCK_KEY}::bigint)`.catch(() => undefined);
    await lock.end();
  }
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `pnpm --filter @replywise/db test:int -- migrate.int.test.ts`
Expected: PASS (both `ensureDatabase` tests and the new one).

- [ ] **Step 5: Bundle** — create `packages/db/tsup.config.ts`:

```ts
import { defineConfig } from "tsup";

// Self-contained migration runner for the Docker images (spec M7b §1.3). It resolves
// ../migrations relative to itself, so images copy dist/ and migrations/ side by side.
export default defineConfig({
  entry: { migrate: "src/bin/migrate.ts" },
  format: ["esm"],
  outExtension: () => ({ js: ".mjs" }),
  platform: "node",
  target: "node22",
  noExternal: [/.*/],
  clean: true,
});
```

In `packages/db/package.json` add `"build": "tsup"` to `scripts` and `"tsup": "^9.0.0"` to `devDependencies`, then run `pnpm install` (lockfile updates with the already-resolved tsup).

In `apps/worker/tsup.config.ts` change `entry` to `{ index: "src/index.ts" }`.

- [ ] **Step 6: Verify the bundle runs standalone**

Run: `pnpm --filter @replywise/db build` then, from the repo root, with the test DB URL exported (`DATABASE_URL=$DATABASE_URL_TEST` read from the process environment, never printed): `node packages/db/dist/migrate.mjs`
Expected: prints `migrations applied`. Then `grep -c "from \"postgres\"\|from \"drizzle-orm" packages/db/dist/migrate.mjs` → `0` (dependencies are bundled).

To get the URL without reading `.env`: `pnpm --filter @replywise/db exec dotenv -e ../../.env -- sh -c 'DATABASE_URL="$DATABASE_URL_TEST" node dist/migrate.mjs'`.

- [ ] **Step 7: Full checks and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test` and `pnpm test:int` (alone).
Expected: all pass.

```bash
git add packages/db apps/worker/tsup.config.ts pnpm-lock.yaml
git commit -m "feat(db): self-contained migration bundle with advisory lock"
```

---

### Task 2: Health route, private-network Redis, cleanup guard

**Files:**
- Create: `apps/web/src/app/api/health/route.ts`
- Test: `apps/web/src/app/api/health/route.test.ts`
- Modify: `packages/queue/src/bullmq.ts:23-38`
- Test: `packages/queue/src/bullmq.test.ts` (create; unit)
- Modify: `packages/db/src/cleanup-e2e.ts`, `packages/db/src/bin/cleanup-e2e.ts`
- Test: `packages/db/src/cleanup-e2e.test.ts`

**Interfaces:**
- Produces: `GET` route handler at `/api/health`; `assertLocalDatabase(url: string): void` in `packages/db/src/cleanup-e2e.ts` (throws `Error("cleanup:e2e: refusing a non-local database host")`).

- [ ] **Step 1: Failing health test** — `apps/web/src/app/api/health/route.test.ts`:

```ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
}));

import { GET } from "./route";

describe("GET /api/health", () => {
  it("answers 200 {ok:true} without caching", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("does not depend on the database or Redis", () => {
    const source = readFileSync(path.join(import.meta.dirname, "route.ts"), "utf8");
    expect(source).not.toMatch(/@replywise\/(db|queue)|@\/lib\/(db|queue)/);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm --filter @replywise/web test -- api/health`
Expected: FAIL (cannot resolve `./route`).

- [ ] **Step 3: Implement** — `apps/web/src/app/api/health/route.ts`:

```ts
import { connection, NextResponse } from "next/server";

// Railway healthcheck (spec M7b §1.1): proves the server answers. It deliberately touches no
// database or Redis, so a slow dependency never fails a deploy.
export async function GET() {
  await connection();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
```

API routes are outside the proxy matcher (`apps/web/src/proxy.ts`), so no session is required.

- [ ] **Step 4: Run it to see it pass**

Run: `pnpm --filter @replywise/web test -- api/health`
Expected: PASS.

- [ ] **Step 5: Failing Redis test** — `packages/queue/src/bullmq.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { createProducerConnection, createRedisConnection } from "./bullmq";

// Railway's private DNS resolves IPv4 and IPv6; ioredis needs family 0 to use both.
describe("Redis connection factories", () => {
  it.each([
    ["worker", createRedisConnection],
    ["producer", createProducerConnection],
  ])("%s connections resolve any address family", (_name, create) => {
    const redis = create("redis://127.0.0.1:1");
    try {
      expect(redis.options.family).toBe(0);
    } finally {
      redis.disconnect();
    }
  });
});
```

Check `packages/queue/vitest.config.ts` excludes `*.int.test.ts` so this file runs in `pnpm test`.

- [ ] **Step 6: Run to fail, then implement**

Run: `pnpm --filter @replywise/queue test` → FAIL (`family` is 4/undefined).
In `packages/queue/src/bullmq.ts` add `family: 0` to both option objects:

```ts
export function createRedisConnection(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: null, family: 0 });
}
```

```ts
  return new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 5_000,
    family: 0,
  });
```

Update the doc comment above `createRedisConnection`: "family 0: Railway's private network resolves both IPv4 and IPv6 (spec M7b §1.2)." Run again → PASS.

- [ ] **Step 7: Failing cleanup guard tests** — append to `packages/db/src/cleanup-e2e.test.ts`:

```ts
import { assertLocalDatabase } from "./cleanup-e2e";

describe("assertLocalDatabase", () => {
  it.each([
    "postgres://u:p@localhost:5432/replywise",
    "postgres://u:p@127.0.0.1:5432/replywise_test",
    "postgres://u:p@[::1]:5432/replywise",
  ])("allows %s", (url) => {
    expect(() => assertLocalDatabase(url)).not.toThrow();
  });

  it.each([
    "postgres://u:p@postgres.railway.internal:5432/railway",
    "postgres://u:p@db.example.com:5432/replywise_test",
    "postgres://u:p@localhost.evil.com:5432/replywise",
  ])("refuses %s", (url) => {
    expect(() => assertLocalDatabase(url)).toThrow("refusing a non-local database host");
  });
});
```

(Merge the import into the existing import line.) Run `pnpm --filter @replywise/db test -- cleanup-e2e` → FAIL.

- [ ] **Step 8: Implement** — in `packages/db/src/cleanup-e2e.ts`:

```ts
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** cleanup:e2e deletes users; it may only ever run against a local Postgres (spec M7b §1.6). */
export function assertLocalDatabase(url: string): void {
  if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
    throw new Error("cleanup:e2e: refusing a non-local database host");
  }
}
```

In `packages/db/src/bin/cleanup-e2e.ts`, inside the existing `try` that parses args (before `createDb`), call `assertLocalDatabase(url);` so the error is printed and the process exits 1 without connecting. Never print the URL.

Run: `pnpm --filter @replywise/db test -- cleanup-e2e` → PASS.

- [ ] **Step 9: Full checks and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`; `pnpm test:int` alone.

```bash
git add apps/web/src/app/api/health packages/queue/src packages/db/src
git commit -m "feat: health route, private-network Redis, local-only cleanup:e2e"
```

---

### Task 3: Docker images, Railway config, CI

**Files:**
- Modify: `apps/web/Dockerfile`, `apps/worker/Dockerfile`
- Create: `apps/web/railway.json`, `apps/worker/railway.json`
- Modify: `.github/workflows/ci.yml:8-10`
- Test: `apps/worker/src/railway-config.test.ts` (validates both JSON files and both Dockerfiles)

**Interfaces:**
- Consumes: Task 1 bundle at `packages/db/dist/migrate.mjs` built by `turbo run build` (web and worker depend on `@replywise/db`, and `build` has `dependsOn: ["^build"]`).
- Produces: images with `/app/db/dist/migrate.mjs` and `/app/db/migrations/`.

- [ ] **Step 1: Failing config test** — `apps/worker/src/railway-config.test.ts`:

```ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const MIGRATE = "node /app/db/dist/migrate.mjs";

describe.each(["web", "worker"])("Railway config for %s", (app) => {
  const config = JSON.parse(read(`apps/${app}/railway.json`));
  const dockerfile = read(`apps/${app}/Dockerfile`);

  it("builds its own Dockerfile and migrates before deploying", () => {
    expect(config.build.builder).toBe("DOCKERFILE");
    expect(config.build.dockerfilePath).toBe(`apps/${app}/Dockerfile`);
    expect(config.deploy.preDeployCommand).toEqual([MIGRATE]);
    expect(config.deploy.restartPolicyType).toBe("ON_FAILURE");
    expect(config.deploy.restartPolicyMaxRetries).toBe(10);
  });

  it("rebuilds on its own code, shared packages and the lockfile", () => {
    expect(config.build.watchPatterns).toEqual(
      expect.arrayContaining([`/apps/${app}/**`, "/packages/**", "/pnpm-lock.yaml"]),
    );
  });

  it("ships the migration bundle next to the migrations", () => {
    expect(dockerfile).toContain("/app/packages/db/dist/migrate.mjs ./db/dist/migrate.mjs");
    expect(dockerfile).toContain("/app/packages/db/migrations ./db/migrations");
  });
});

it("only the web service has a healthcheck", () => {
  const web = JSON.parse(read("apps/web/railway.json"));
  const worker = JSON.parse(read("apps/worker/railway.json"));
  expect(web.deploy.healthcheckPath).toBe("/api/health");
  expect(web.deploy.healthcheckTimeout).toBe(120);
  expect(worker.deploy.healthcheckPath).toBeUndefined();
});
```

Run: `pnpm --filter @replywise/worker test -- railway-config` → FAIL (files missing).

- [ ] **Step 2: Railway config files**

`apps/web/railway.json`:

```json
{
  "$schema": "https://railway.com/railway.schema.json",
  "build": {
    "builder": "DOCKERFILE",
    "dockerfilePath": "apps/web/Dockerfile",
    "watchPatterns": [
      "/apps/web/**",
      "/packages/**",
      "/package.json",
      "/pnpm-lock.yaml",
      "/pnpm-workspace.yaml",
      "/turbo.json",
      "/tsconfig.base.json"
    ]
  },
  "deploy": {
    "preDeployCommand": ["node /app/db/dist/migrate.mjs"],
    "healthcheckPath": "/api/health",
    "healthcheckTimeout": 120,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 10
  }
}
```

`apps/worker/railway.json`: the same with `apps/worker/...` paths and no `healthcheckPath`/`healthcheckTimeout`.

- [ ] **Step 3: Dockerfiles**

`apps/web/Dockerfile`, runner stage, after the `public` COPY line:

```dockerfile
# Pre-deploy migration runner (spec M7b §1.3): node /app/db/dist/migrate.mjs
COPY --from=builder --chown=app:app /app/packages/db/dist/migrate.mjs ./db/dist/migrate.mjs
COPY --from=builder --chown=app:app /app/packages/db/migrations ./db/migrations
```

`apps/worker/Dockerfile`: replace the two lines

```dockerfile
# dist/*.js resolves ../migrations relative to itself
COPY --from=builder --chown=app:app /app/packages/db/migrations ./apps/worker/migrations
```

with the same two COPY lines and comment as the web image. The builder stage already runs `pnpm turbo run build --filter=@replywise/<app>`, which builds `@replywise/db` first.

Run: `pnpm --filter @replywise/worker test -- railway-config` → PASS.

- [ ] **Step 4: CI cancellation only for PRs** — in `.github/workflows/ci.yml`:

```yaml
concurrency:
  group: ci-${{ github.ref }}
  # Railway's "Wait for CI" treats a cancelled run on main as blocking; only PR runs cancel.
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

- [ ] **Step 5: Checks and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`.

```bash
git add apps/web/Dockerfile apps/worker/Dockerfile apps/web/railway.json apps/worker/railway.json apps/worker/src/railway-config.test.ts .github/workflows/ci.yml
git commit -m "build: Railway config, migration bundle in both images, CI cancels only PRs"
```

- [ ] **Step 6 (controller, not the implementer): image check** — when free memory allows, `docker build -f apps/worker/Dockerfile -t replywise-worker .` then `docker run --rm --network host -e DATABASE_URL=<test db url from env> replywise-worker node /app/db/dist/migrate.mjs` → `migrations applied`. The web image build is the heavier one; build it once before the PR if memory allows, otherwise rely on Railway's first build.

---

### Task 4: Deploy guide and README

**Files:**
- Create: `docs/deploy/railway.md`
- Modify: `README.md` (Deployment section, lines ~40-50)
- Modify: `.env.example` (CLIENT_IP_HEADER comment)
- Modify: `docs/superpowers/notes/2026-11-16-m2-followups.md` (M7b decisions)

- [ ] **Step 1: Write `docs/deploy/railway.md`** with these sections, in this order (content from spec §1–§3):
  1. *Overview* — four services, the private network, auto-deploy after CI, approximate cost (US$5/month Hobby including US$5 usage; ~US$5–10 total).
  2. *One-time setup on Railway* — numbered steps: account + Hobby + connect GitHub; new project; add Postgres and Redis templates (no public networking); add service `web` from the repo, Settings → Config file path `/apps/web/railway.json`; same for `worker` with `/apps/worker/railway.json`; web → Settings → Networking → Generate domain; both → Settings → "Wait for CI" on; Postgres → Backups → enable the daily schedule.
  3. *Variables* — the spec §1 table verbatim, with `REDIS_URL` as `${{Redis.REDIS_URL}}` and `DATABASE_URL` as `${{Postgres.DATABASE_URL}}`; which are sealed (`LOCAL_KEKS`, `BETTER_AUTH_SECRET`, every `*_CLIENT_SECRET`); the generation commands copied from `.env.example`; "never reuse development values, never paste them in a chat".
  4. *Google Cloud* — add `https://<domain>/api/oauth/gmail/callback` (and the login client's callback if used); consent screen Testing → In production; the unverified-app screen (Advanced → continue), 100-user cap, verification deferred to M7c.
  5. *First use* — sign up, connect Gmail, add the Anthropic key, wait for the first sync.
  6. *Deploys and rollback* — merge to `main` → CI → pre-deploy migrations → health check; rollback via Redeploy on an earlier deployment; migrations are not rolled back.
  7. *Migration rule* — expand-only; removing/renaming takes two PRs.
  8. *Logs* — Railway log explorer, pino JSON, `LOG_LEVEL=info`; useful filters (`level:50` for errors).
  9. *Smoke test checklist* — spec §3 list, as checkboxes.

- [ ] **Step 2: README** — replace the "Release step…" and "Required env…" lines in *Deployment* with:

```markdown
Production runs on Railway: see [docs/deploy/railway.md](docs/deploy/railway.md). Each image runs
`node /app/db/dist/migrate.mjs` as its pre-deploy step (migrations are serialised by an advisory
lock). Migrations must be expand-only: old code briefly runs against the new schema and a rollback
does not revert them. Required env: see `.env.example`; on Railway set `CLIENT_IP_HEADER=x-real-ip`.
```

- [ ] **Step 3: `.env.example`** — extend the `CLIENT_IP_HEADER` comment: `# Railway: x-real-ip.`

- [ ] **Step 4: Decisions note** — add an "M7b decisions" section to `docs/superpowers/notes/2026-11-16-m2-followups.md` listing: Railway over Vercel (worker + private network), Railway subdomain, sealed-variable KEK (KMS deferred to M7c), logs only, approach A with Wait for CI, empty production data, both services migrate under an advisory lock, `cleanup:e2e` local-only, `X-Real-IP` per Railway's specs page (overwrite not contractually documented; staff say it is overwritten at the edge).

- [ ] **Step 5: Checks and commit**

Run: `pnpm lint`.

```bash
git add docs/deploy/railway.md README.md .env.example docs/superpowers/notes/2026-11-16-m2-followups.md
git commit -m "docs: Railway deploy guide, expand-only migrations, M7b decisions"
```
