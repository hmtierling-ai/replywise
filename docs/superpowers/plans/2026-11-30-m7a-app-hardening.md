# M7a App Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden Replywise for personal use before hosting: close the M6 follow-ups, add per-user AI limits, a nonce-based CSP, a trusted client-IP header, a safer OAuth callback, bounded enqueues with pino logging in the web app, and run e2e against its own database and Redis index.

**Architecture:**
- M6 follow-ups stay inside their modules: the worker send job maps only 400/401/403/404 to `send_rejected` and deletes the orphan Gmail draft a losing run created (Gmail drafts delete, not a send endpoint); `scheduleSend` takes a per-user transaction advisory lock and carries the 20-per-hour check as a subquery condition; the Gmail-search lock stores a random owner token and is released by a Lua compare-and-delete.
- AI limits are one Postgres query, `countAiRequests(db, userId, task, now)` in `@replywise/db` (usage events in the rolling hour plus fresh pending summaries/drafts), compared with `AI_HOURLY_LIMITS` from `@replywise/core` by the web Summarize/Generate actions, the worker's auto-draft step and the classification scan.
- Web security: `proxy.ts` makes a nonce per request and sets `script-src 'self' 'nonce-…' 'strict-dynamic'` on the response and on the forwarded request (Next.js reads the nonce from the request's CSP header; `x-nonce` feeds next-themes). The root layout reads `x-nonce` inside `<Suspense>`, so **every page renders per request**. The client IP comes only from `CLIENT_IP_HEADER` for both Better Auth (`advanced.ipAddress.ipAddressHeaders`) and the audit context.
- Robustness: the web `getQueue()` wraps `enqueue` with a 5 s bound (`QueueUnavailableError` → fixed code `queue_unavailable`); `getValidAccessToken` throws `MailboxNotReadyError`; web server code logs through `@replywise/observability` with error class/SQLSTATE only.
- e2e uses `replywise_test` (created and migrated by a Playwright global setup) and Redis index 1; `reuseExistingServer` is off. A dry-run-by-default script removes old `@example.com` users from the dev database.

**Tech Stack:** pnpm 11 + Turborepo, TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Next.js 16.4 (cacheComponents), Better Auth 1.7.25, Drizzle 0.45 + postgres.js, Postgres 17, BullMQ / ioredis, Zod 4, Vitest, Playwright, Biome. No new npm packages.

**Spec:** `docs/superpowers/specs/2026-11-30-m7a-app-hardening-design.md` (binding).

## Global Constraints

### Toolchain
- pnpm 11 + Turborepo; TS strict with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` (use conditional spreads; handle `undefined` from indexing).
- Next.js 16.4 with `cacheComponents`: session/DB/`params`/`searchParams`/`headers()` reads inside `<Suspense>`, `await connection()` before `new Date()` in render, no `force-dynamic`. Read `apps/web/node_modules/next/dist/docs/` before touching Next APIs.
- Drizzle 0.45 + postgres.js; Postgres 17; BullMQ/ioredis; Zod 4; Vitest; Playwright e2e always with `--workers=1`; Biome (`pnpm lint` = `biome check .`, `pnpm format` writes fixes).
- **No new dependencies.** Never add pnpm `minimumReleaseAgeExclude`. Task 7 adds the workspace package `@replywise/observability` and `pino` (`^10.4.0`, the version the worker already lists and the lockfile already resolves) to `apps/web/package.json`; no new package enters the lockfile.

### Database
- Postgres 55P04: Drizzle applies all pending migrations in one transaction, so a new migration must not use the `draft_status` values `scheduled`/`sending`/`sent`/`send_failed` in defaults, data or partial-index predicates. **This plan adds no migration.**

### Data and security
- Every web query is scoped by the signed-in `userId`. Worker queries take ids from trusted payloads.
- DB state transitions are conditional `UPDATE … WHERE status = <expected>`.
- Fixed error codes only. Never log bodies, recipients, tokens, email addresses, subjects or search text; log error class names and SQLSTATEs only.
- AI limits per user per rolling hour: `summarize` 30, `draft` 30, `classify` 300. Over the limit the web actions return `ai_rate_limited` ("Hourly limit for this action reached — try again later") and nothing is charged or enqueued; auto-draft is skipped silently; the scan skips that user's threads.
- Client IP only from `CLIENT_IP_HEADER` (lowercase header name). Unset: no IP from headers. `x-forwarded-for` is never trusted on its own.
- CSP: per-request nonce with `'strict-dynamic'`; no `'unsafe-inline'` in `script-src`. Other directives unchanged.
- Every web enqueue is bounded to 5 s; on failure the action returns `queue_unavailable` ("Background service unavailable — try again") and leaves nothing pending.

### No-send guard (`packages/mail/src/no-send.test.ts`)
- `drafts/send` appears only in `packages/mail/src/gmail-send.ts`; `createGmailSendApi` is imported only by `apps/worker/src/jobs/send-draft.ts`.
- Never write a slash directly followed by `send`, `/reply`, `/forward`, `drafts.send`, `messages.send` or `mail.send` in scanned files, **comments included**. Gmail drafts delete (`DELETE …/drafts/{id}`) is allowed and must not trip the guard: build its URL as `${DRAFTS}/${encodeURIComponent(draftId)}`.

### Machine and infrastructure
- ~8 GB RAM: no step starts a dev server. e2e runs only through the Playwright config (which builds and starts its own server) with `--workers=1`; keep :3000 and :4010 free.
- Postgres and Redis run from the main checkout's compose project (`D:\replywise`). Never run `docker compose` from a worktree. Docker CLI: `"/c/Program Files/Docker/Docker/resources/bin/docker.exe"`.
- `pnpm test:int` and e2e both use `replywise_test` from Task 10 on: never run them at the same time.
- Dev cleanup script: the plan only creates it (dry run by default). **Never run it with `--apply`**; the controller runs the dry run and applies it only after the user approves the counts.

### Commits
- One commit per task, conventional message, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Git identity is already configured. Run `pnpm format` and `pnpm lint` before each commit.

---

## File map (M7a)

```
packages/mail/src/{http,gmail-drafts}.ts (+ gmail-drafts.test.ts)          requestDelete, GmailDraftsApi.deleteDraft
packages/db/src/queries/send.ts (+ send.int.test.ts)                        recordSendDraftId → boolean, atomic scheduleSend
packages/db/src/queries/ai-limits.ts NEW (+ .int.test.ts)                   countAiRequests
packages/db/src/queries/ai.ts (+ ai.int.test.ts)                            listThreadsPendingClassification returns userId
packages/db/src/queries/mailboxes.ts (+ .int.test.ts)                       deleteOAuthState
packages/db/src/migrate.ts (+ migrate.int.test.ts NEW)                      ensureDatabase
packages/db/src/cleanup-e2e.ts NEW (+ .int.test.ts), src/bin/cleanup-e2e.ts NEW, package.json   cleanup:e2e
packages/core/src/ai.ts (+ ai.test.ts)                                      AI_HOURLY_LIMITS, AI_LIMIT_WINDOW_MS
packages/config/src/env.ts (+ env.test.ts)                                  CLIENT_IP_HEADER
packages/mailbox/src/{errors,connect,access-token,testing}.ts (+ int tests) already_connected, revoke, abandonConnect, MailboxNotReadyError
packages/sync/src/errors.ts (+ test)                                        MailboxNotReadyError copy
apps/worker/src/jobs/{send-draft,enqueue-classifications,classify-thread,generation-errors,save-draft}.ts (+ tests)
apps/web/src/proxy.ts (+ proxy.test.ts NEW), lib/security-headers.ts (+ test), next.config.ts, app/layout.tsx
apps/web/src/lib/{request-context,mailbox,auth,queue,nav-counts,redis-limiter,search-limit,search-limit.testing,search-messages,mailbox-messages,draft-messages}.ts
apps/web/src/lib/{logger,log-fields,bounded-queue}.ts NEW (+ tests), lib/no-console.test.ts NEW
apps/web/src/app/(app)/thread/[id]/{actions,send-actions}.ts (+ tests), app/api/oauth/[provider]/callback/route.ts
apps/web/src/components/thread/{summarize-form,generate-form}.tsx NEW; summary-panel.tsx, reply-composer.tsx
apps/web/src/components/mailboxes/{connect-buttons,mailbox-list}.tsx
apps/web/playwright.config.ts, e2e/{helpers,seed,mailboxes.spec,drafts.spec}.ts, e2e/{security.spec,global-setup,test-env}.ts NEW
.env.example, README.md, docs/superpowers/notes/2026-11-16-m2-followups.md
```

---

### Task 1: Send follow-ups — rejection codes and orphan draft deletion

**Files:**
- Modify: `packages/mail/src/http.ts`, `packages/mail/src/gmail-drafts.ts`
- Test: `packages/mail/src/gmail-drafts.test.ts`
- Modify: `packages/db/src/queries/send.ts` (`recordSendDraftId`)
- Test: `packages/db/src/queries/send.int.test.ts`
- Modify: `apps/worker/src/jobs/send-draft.ts`
- Test: `apps/worker/src/send.int.test.ts`, `apps/worker/src/generation.int.test.ts` (fake gains `deleteDraft`)

**Interfaces:**
- Produces:
  - `requestDelete(fetchImpl: FetchLike, url: string, accessToken: string): Promise<void>` in `packages/mail/src/http.ts` (not exported from the package index).
  - `GmailDraftsApi.deleteDraft(draftId: string): Promise<void>` — a missing draft (404) counts as deleted.
  - `recordSendDraftId(db, draftId, providerDraftId): Promise<boolean>` — false when the row is no longer `sending` with no marker.
  - Send job: after the send call, only HTTP 400/401/403/404 → `send_rejected`; any other non-rate-limit failure → `send_unconfirmed`.

- [ ] **Step 1: Write the failing Gmail drafts tests**

Append inside the `describe("createGmailDraftsApi", …)` block of `packages/mail/src/gmail-drafts.test.ts`:
```ts
  it("deletes a draft with DELETE and no body", async () => {
    const calls: Array<{ method: string | undefined; url: string; body: unknown }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ method: init?.method, url: String(url), body: init?.body });
      return new Response(null, { status: 204 });
    };
    const api = createGmailDraftsApi("tok", { fetch: fetchImpl });
    await expect(api.deleteDraft("d/1")).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        method: "DELETE",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/drafts/d%2F1",
        body: undefined,
      },
    ]);
  });

  it("treats a missing draft as deleted and rethrows other delete failures", async () => {
    await expect(
      createGmailDraftsApi("tok", { fetch: fakeFetch(404).fetchImpl }).deleteDraft("d1"),
    ).resolves.toBeUndefined();
    await expect(
      createGmailDraftsApi("tok", { fetch: fakeFetch(500).fetchImpl }).deleteDraft("d1"),
    ).rejects.toBeInstanceOf(ProviderHttpError);
  });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/mail test src/gmail-drafts.test.ts`
Expected: FAIL — `api.deleteDraft is not a function` (and a type error on `deleteDraft`).

- [ ] **Step 3: Implement `requestDelete` and `deleteDraft`**

In `packages/mail/src/http.ts`, add after `requestJson`:
```ts
/** DELETE with the same timeout and error classification as getJson; any body is ignored. */
export async function requestDelete(
  fetchImpl: FetchLike,
  url: string,
  accessToken: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    throw classify(error, url);
  }
  await jsonOrThrow(response, url);
}
```

In `packages/mail/src/gmail-drafts.ts`:
- change the import to `import { ProviderHttpError, requestDelete, requestJson } from "./http";`
- replace the interface with:
```ts
/**
 * Write access limited to drafts.create / drafts.update / drafts.delete. Deliberately has no
 * delivery capability.
 */
export interface GmailDraftsApi {
  createDraft(input: { raw: string; threadId: string }): Promise<{ draftId: string }>;
  /** null when the draft no longer exists in Gmail (deleted or already handled by the user). */
  updateDraft(
    draftId: string,
    input: { raw: string; threadId: string },
  ): Promise<{ draftId: string } | null>;
  /** Removes a draft nobody needs any more. A draft that is already gone counts as deleted. */
  deleteDraft(draftId: string): Promise<void>;
}
```
- add this method after `updateDraft` in the object returned by `createGmailDraftsApi`:
```ts
    async deleteDraft(draftId) {
      const url = `${DRAFTS}/${encodeURIComponent(draftId)}`;
      try {
        await requestDelete(fetchImpl, url, accessToken);
      } catch (error) {
        if (error instanceof ProviderHttpError && error.status === 404) return;
        throw error;
      }
    },
```

- [ ] **Step 4: Run the mail tests, including the no-send guard**

Run: `pnpm --filter @replywise/mail test`
Expected: PASS, including all `no-send guard` tests (the delete URL has no slash followed by `send`).

- [ ] **Step 5: Make `recordSendDraftId` report whether it applied**

In `packages/db/src/queries/send.ts` replace `recordSendDraftId` with:
```ts
/**
 * Worker-only. Keeps the Gmail draft id so a retry updates that draft instead of adding one.
 * Refused (false) once the send was attempted or the row left `sending`: the draft being sent
 * must never be repointed, and the caller then owns a Gmail draft no row points to.
 */
export async function recordSendDraftId(
  db: DbExecutor,
  draftId: string,
  providerDraftId: string,
): Promise<boolean> {
  const rows = await db
    .update(replyDrafts)
    .set({ providerDraftId })
    .where(
      and(
        eq(replyDrafts.id, draftId),
        eq(replyDrafts.status, "sending"),
        isNull(replyDrafts.error),
      ),
    )
    .returning({ id: replyDrafts.id });
  return rows.length > 0;
}
```

In `packages/db/src/queries/send.int.test.ts`, test "leaves a marked row alone when a losing run fails or repoints it before the send call": replace
```ts
    await recordSendDraftId(db, id, "r-2");
```
with
```ts
    expect(await recordSendDraftId(db, id, "r-2")).toBe(false);
```
and replace
```ts
    await recordSendDraftId(db, fresh, "r-3");
```
with
```ts
    expect(await recordSendDraftId(db, fresh, "r-3")).toBe(true);
```

Run: `pnpm --filter @replywise/db test:int src/queries/send.int.test.ts`
Expected: PASS.

- [ ] **Step 6: Write the failing worker tests**

In `apps/worker/src/send.int.test.ts`:

(a) Replace the whole `fakeDrafts` function with:
```ts
function fakeDrafts(errors: Error[] = []) {
  const calls = { create: 0, update: [] as string[] };
  const deleted: string[] = [];
  const factory: GmailDraftsFactory = () => ({
    async createDraft() {
      calls.create += 1;
      const error = errors.shift();
      if (error) throw error;
      return { draftId: "r-1" };
    },
    async updateDraft(id) {
      calls.update.push(id);
      const error = errors.shift();
      if (error) throw error;
      return { draftId: id };
    },
    async deleteDraft(id) {
      deleted.push(id);
    },
  });
  return { factory, calls, deleted };
}
```

(b) In "never fails a send another run already attempted when its own draft write fails", add to the inline factory after `updateDraft`:
```ts
      async deleteDraft() {
        throw new Error("unexpected");
      },
```
and change `handler({ factory, calls: { create: 0, update: [] } }, sender)` to `handler({ factory, calls: { create: 0, update: [] }, deleted: [] }, sender)`.

(c) In "writes the Gmail draft, sends it once and records the result", after `expect(sender.calls).toEqual(["r-1"]);` add:
```ts
    expect(drafts.deleted).toEqual([]);
```

(d) Replace the test "maps a timeout to send_unconfirmed and a 4xx to send_rejected" with:
```ts
  it("maps only 400, 401, 403 and 404 to send_rejected; timeouts and other 4xx are unconfirmed", async () => {
    const cases = [
      [0, "send_unconfirmed"],
      [400, "send_rejected"],
      [401, "send_rejected"],
      [403, "send_rejected"],
      [404, "send_rejected"],
      [408, "send_unconfirmed"],
      [409, "send_unconfirmed"],
    ] as const;
    for (const [status, code] of cases) {
      await resetTestDb(handle.db);
      const s = await seed();
      await expect(
        handler(fakeDrafts(), fakeSender([new ProviderHttpError(status, "/x")]))(
          { draftId: s.draftId },
          first,
        ),
      ).rejects.toBeInstanceOf(UnrecoverableError);
      expect((await getDraftForWorker(handle.db, s.draftId))?.error, `HTTP ${status}`).toBe(code);
    }
  });
```

(e) Add inside `describe("sendDraftHandler", …)`:
```ts
  it("deletes the new Gmail draft of a run that lost the send to another run", async () => {
    const s = await seed();
    const deleted: string[] = [];
    // This run creates a new Gmail draft; meanwhile another run marks the attempt.
    const factory: GmailDraftsFactory = () => ({
      async createDraft() {
        await handle.db
          .update(replyDrafts)
          .set({ error: SEND_ATTEMPTED })
          .where(eq(replyDrafts.id, s.draftId));
        return { draftId: "r-orphan" };
      },
      async updateDraft() {
        throw new Error("unexpected");
      },
      async deleteDraft(id) {
        deleted.push(id);
      },
    });
    const sender = fakeSender();
    await handler({ factory, calls: { create: 0, update: [] }, deleted }, sender)(
      { draftId: s.draftId },
      first,
    );
    expect(deleted).toEqual(["r-orphan"]);
    expect(sender.calls).toEqual([]);
    expect(await getDraftForWorker(handle.db, s.draftId)).toMatchObject({
      status: "sending",
      error: SEND_ATTEMPTED,
      providerDraftId: null,
    });
    expect(await auditActions()).toEqual([]);
  });

  it("still stops quietly when the orphan Gmail draft cannot be deleted", async () => {
    const s = await seed();
    const factory: GmailDraftsFactory = () => ({
      async createDraft() {
        await handle.db
          .update(replyDrafts)
          .set({ error: SEND_ATTEMPTED })
          .where(eq(replyDrafts.id, s.draftId));
        return { draftId: "r-orphan" };
      },
      async updateDraft() {
        throw new Error("unexpected");
      },
      async deleteDraft() {
        throw new ProviderHttpError(500, "/gmail/v1/users/me/drafts/r-orphan");
      },
    });
    const sender = fakeSender();
    await expect(
      handler({ factory, calls: { create: 0, update: [] }, deleted: [] }, sender)(
        { draftId: s.draftId },
        first,
      ),
    ).resolves.toBeUndefined();
    expect(sender.calls).toEqual([]);
  });
```

In `apps/worker/src/generation.int.test.ts`, inside `fakeGmailDrafts`, add after the `updateDraft` method of the returned object:
```ts
      async deleteDraft() {},
```

- [ ] **Step 7: Run them to verify they fail**

Run: `pnpm --filter @replywise/worker test:int src/send.int.test.ts`
Expected: FAIL — HTTP 408/409 give `send_rejected`, and `deleted` is `[]` in the orphan test.

- [ ] **Step 8: Implement the send-job changes**

In `apps/worker/src/jobs/send-draft.ts`:
- change the mail import to `import { type GmailDraftsApi, type GmailSendFactory, ProviderHttpError } from "@replywise/mail";`
- add below `MAX_EARLY_MS`:
```ts
/**
 * Statuses that prove Gmail refused the send (spec M7a §5): the reply may be confirmed again.
 * Any other failure after the call may have reached Gmail is send_unconfirmed.
 */
const SEND_REJECTED_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404]);

/**
 * A run that lost the send to another run created a Gmail draft no row points to: delete it so
 * no second copy of the reply stays in Gmail Drafts. Best effort; drafts.delete is not delivery.
 */
async function discardOrphanDraft(
  deps: SendDraftDeps,
  drafts: GmailDraftsApi,
  orphanDraftId: string,
  meta: { draftId: string; threadId: string; mailAccountId: string },
): Promise<void> {
  try {
    await drafts.deleteDraft(orphanDraftId);
    deps.logger.info(meta, "orphan gmail draft deleted");
  } catch (error) {
    deps.logger.warn({ ...meta, error: safeErrorFields(error) }, "orphan gmail draft not deleted");
  }
}
```
- in `deliver`, replace the block
```ts
    ({ accessToken } = await getValidAccessToken(deps.mailbox, source.thread.mailAccountId));
    const written = await writeGmailDraft(deps.gmailDrafts(accessToken), draft.providerDraftId, {
      raw,
      threadId: source.thread.providerThreadId,
    });
    providerDraftId = written;
    if (written !== draft.providerDraftId) {
      await withWriteRetries(() => recordSendDraftId(deps.db, draftId, written));
    }
```
with
```ts
    ({ accessToken } = await getValidAccessToken(deps.mailbox, source.thread.mailAccountId));
    const drafts = deps.gmailDrafts(accessToken);
    const written = await writeGmailDraft(drafts, draft.providerDraftId, {
      raw,
      threadId: source.thread.providerThreadId,
    });
    providerDraftId = written;
    if (written !== draft.providerDraftId) {
      const recorded = await withWriteRetries(() => recordSendDraftId(deps.db, draftId, written));
      if (!recorded) {
        // Another run marked the attempt (it sends its own draft) or the row left `sending`.
        await discardOrphanDraft(deps, drafts, written, meta);
        deps.logger.info({ draftId }, "draft send already attempted");
        return;
      }
    }
```
- replace
```ts
    const rejected =
      error instanceof ProviderHttpError && error.status >= 400 && error.status < 500;
```
with
```ts
    const rejected =
      error instanceof ProviderHttpError && SEND_REJECTED_STATUSES.has(error.status);
```

- [ ] **Step 9: Run the worker integration tests and the guard**

Run: `pnpm --filter @replywise/worker test:int src/send.int.test.ts src/generation.int.test.ts`
Expected: PASS.
Run: `pnpm --filter @replywise/mail test src/no-send.test.ts && pnpm typecheck`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
pnpm format && pnpm lint
git add packages/mail/src/http.ts packages/mail/src/gmail-drafts.ts packages/mail/src/gmail-drafts.test.ts packages/db/src/queries/send.ts packages/db/src/queries/send.int.test.ts apps/worker/src/jobs/send-draft.ts apps/worker/src/send.int.test.ts apps/worker/src/generation.int.test.ts
git commit -m "fix(worker): narrow send_rejected to 400/401/403/404 and delete a losing run's orphan draft" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Send and search follow-ups — atomic send limit and lock owner

**Files:**
- Modify: `packages/db/src/queries/send.ts` (`scheduleSend`)
- Test: `packages/db/src/queries/send.int.test.ts`
- Modify: `apps/web/src/app/(app)/thread/[id]/send-actions.ts`
- Test: `apps/web/src/app/(app)/thread/[id]/send-actions.test.ts`
- Modify: `apps/web/src/lib/search-limit.ts`, `apps/web/src/lib/search-limit.testing.ts`, `apps/web/src/lib/redis-limiter.ts`
- Test: `apps/web/src/lib/search-limit.test.ts`, `apps/web/src/lib/redis-limiter.test.ts`

**Interfaces:**
- Produces:
  - `scheduleSend(db: Db, userId, draftId, expectedCiphertext: Buffer, sendAt: Date, now: Date): Promise<boolean>` — now takes `Db` (it opens a transaction) and refuses when the user already has `SEND_RATE_LIMIT` sends in the window.
  - `LimiterStore` becomes `{ setIfAbsent(key, value, ttlMs): Promise<boolean>; increment(key, ttlMs): Promise<number>; removeIfEquals(key, value): Promise<boolean> }` (`remove` is gone).
  - `acquireGmailSearchSlot(store, userId, now, token = randomUUID())`.
  - `COMPARE_AND_DELETE` (Lua source) exported from `apps/web/src/lib/redis-limiter.ts`.

- [ ] **Step 1: Write the failing DB tests**

In `packages/db/src/queries/send.int.test.ts`, add `SEND_RATE_LIMIT,` to the `./send` import list (between `SEND_DELAY_MS,` and `scheduleSend,`), then append:
```ts
describe("atomic send limit", () => {
  it("refuses to schedule at the hourly limit", async () => {
    const { alice, thread } = await seed();
    for (let i = 0; i < SEND_RATE_LIMIT; i++) {
      await draft(alice.id, thread.id, { status: "sent", sentAt: at(-MIN) });
    }
    const id = await draft(alice.id, thread.id);
    expect(await scheduleSend(db, alice.id, id, BODY, at(SEND_DELAY_MS), NOW)).toBe(false);
    expect((await getDraftForUser(db, alice.id, id))?.status).toBe("generated");
  });

  it("never exceeds the limit when two tabs confirm at the same time", async () => {
    const { alice, thread } = await seed();
    for (let i = 0; i < SEND_RATE_LIMIT - 1; i++) {
      await draft(alice.id, thread.id, { status: "sent", sentAt: at(-MIN) });
    }
    const a = await draft(alice.id, thread.id);
    const b = await draft(alice.id, thread.id);
    const results = await Promise.all([
      scheduleSend(db, alice.id, a, BODY, at(SEND_DELAY_MS), NOW),
      scheduleSend(db, alice.id, b, BODY, at(SEND_DELAY_MS), NOW),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await countRecentSends(db, alice.id, NOW)).toBe(SEND_RATE_LIMIT);
  });

  it("does not count other users' sends", async () => {
    const { alice, bob, thread } = await seed();
    for (let i = 0; i < SEND_RATE_LIMIT; i++) {
      await draft(bob.id, thread.id, { status: "sent", sentAt: at(-MIN) });
    }
    const id = await draft(alice.id, thread.id);
    expect(await scheduleSend(db, alice.id, id, BODY, at(SEND_DELAY_MS), NOW)).toBe(true);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/db test:int src/queries/send.int.test.ts`
Expected: FAIL — "refuses to schedule at the hourly limit" gets `true`.

- [ ] **Step 3: Implement the atomic limit**

In `packages/db/src/queries/send.ts`:
- change `import type { DbExecutor } from "../client";` to `import type { Db, DbExecutor } from "../client";`
- replace `scheduleSend` with:
```ts
/**
 * generated|edited|saved (or send_failed with a resendable code) → scheduled. Refused while a
 * non-stale save to Gmail is in flight, for non-Gmail mailboxes, and when the user already has
 * SEND_RATE_LIMIT sends in the window (spec M7a §5). Enqueue only on true.
 * `expectedCiphertext` is the body the caller checked against the confirmation: encryption is
 * randomised, so any re-save since then changes the bytes and the update does not apply.
 *
 * The limit is a subquery condition of the update. Under READ COMMITTED that alone would not see
 * another tab's uncommitted schedule, so a per-user transaction advisory lock serializes the
 * user's confirms first; the update then runs on a snapshot taken after the lock.
 */
export async function scheduleSend(
  db: Db,
  userId: string,
  draftId: string,
  expectedCiphertext: Buffer,
  sendAt: Date,
  now: Date,
): Promise<boolean> {
  const windowStart = new Date(now.getTime() - SEND_RATE_WINDOW_MS).toISOString();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`send_rate:${userId}`}))`);
    const rows = await tx
      .update(replyDrafts)
      .set({ status: "scheduled", sendAt, error: null, updatedAt: now })
      .where(
        and(
          eq(replyDrafts.id, draftId),
          eq(replyDrafts.userId, userId),
          eq(replyDrafts.bodyCiphertext, expectedCiphertext),
          or(
            inArray(replyDrafts.status, [...SENDABLE]),
            and(
              eq(replyDrafts.status, "send_failed"),
              inArray(replyDrafts.error, [...RESENDABLE_FAILURES]),
            ),
          ),
          or(
            isNull(replyDrafts.saveRequestedAt),
            lt(replyDrafts.saveRequestedAt, new Date(now.getTime() - SAVE_STALE_MS)),
          ),
          sql`exists (
            select 1 from ${threads} t
            join ${mailAccounts} ma on ma.id = t.mail_account_id
            where t.id = ${replyDrafts.threadId} and ma.user_id = ${userId} and ma.provider = 'gmail'
          )`,
          sql`(
            select count(*) from ${replyDrafts} r
            where r.user_id = ${userId}
              and (r.sent_at >= ${windowStart}::timestamptz or r.status in ('scheduled', 'sending'))
          ) < ${SEND_RATE_LIMIT}`,
        ),
      )
      .returning({ id: replyDrafts.id });
    return rows.length > 0;
  });
}
```

Run: `pnpm --filter @replywise/db test:int src/queries/send.int.test.ts`
Expected: PASS (all existing `scheduleSend` tests still get `true`/`false` as before).

- [ ] **Step 4: Move the action's limit check behind the update (failing test first)**

In `apps/web/src/app/(app)/thread/[id]/send-actions.test.ts` replace the test "refuses at 20 sends in the last hour" with:
```ts
  it("answers send_rate_limited when the update was refused at 20 sends in the last hour", async () => {
    dbMocks.scheduleSend.mockResolvedValue(false);
    dbMocks.countRecentSends.mockResolvedValue(20);
    await expect(scheduleSendAction({ draftId: DRAFT_ID, expectedBody: STORED })).resolves.toEqual({
      ok: false,
      error: "send_rate_limited",
    });
    expect(dbMocks.scheduleSend).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });
```

Run: `pnpm --filter @replywise/web test send-actions`
Expected: FAIL — `scheduleSend` was called 0 times.

In `apps/web/src/app/(app)/thread/[id]/send-actions.ts` replace
```ts
  const now = new Date();
  if ((await countRecentSends(db, user.id, now)) >= SEND_RATE_LIMIT) {
    return fail("send_rate_limited");
  }
  const sendAt = new Date(now.getTime() + SEND_DELAY_MS);
  // Only the ciphertext checked above may be scheduled: a save from another tab in between
  // changes it, and the conditional update then does not apply.
  if (!(await scheduleSend(db, user.id, draftId, draft.bodyCiphertext, sendAt, now))) {
    const current = await getDraftForUser(db, user.id, draftId);
    if (current && !current.bodyCiphertext.equals(draft.bodyCiphertext)) {
      return fail("draft_changed");
    }
    return fail("not_sendable");
  }
```
with
```ts
  const now = new Date();
  const sendAt = new Date(now.getTime() + SEND_DELAY_MS);
  // Only the ciphertext checked above may be scheduled: a save from another tab in between
  // changes it, and the conditional update then does not apply. The hourly limit is part of the
  // same update, so two tabs confirming at once cannot exceed it (spec M7a §5).
  if (!(await scheduleSend(db, user.id, draftId, draft.bodyCiphertext, sendAt, now))) {
    const current = await getDraftForUser(db, user.id, draftId);
    if (current && !current.bodyCiphertext.equals(draft.bodyCiphertext)) {
      return fail("draft_changed");
    }
    if ((await countRecentSends(db, user.id, now)) >= SEND_RATE_LIMIT) {
      return fail("send_rate_limited");
    }
    return fail("not_sendable");
  }
```

Run: `pnpm --filter @replywise/web test send-actions`
Expected: PASS.

- [ ] **Step 5: Write the failing lock-owner tests**

In `apps/web/src/lib/search-limit.test.ts`, append inside `describe("acquireGmailSearchSlot", …)`:
```ts
  it("releases only its own lock, never a newer search's", async () => {
    const store = memoryStore();
    const slow = await acquireGmailSearchSlot(store, "u1", NOW, "token-a");
    expect(slow.ok).toBe(true);
    // The slow search's lock expired and a second search took the slot.
    store.keys.delete("rw:gmail-search:lock:u1");
    expect((await acquireGmailSearchSlot(store, "u1", NOW, "token-b")).ok).toBe(true);
    if (slow.ok) await slow.release();
    expect(store.keys.get("rw:gmail-search:lock:u1")).toBe("token-b");
    expect((await acquireGmailSearchSlot(store, "u1", NOW, "token-c")).ok).toBe(false);
  });
```

In `apps/web/src/lib/redis-limiter.test.ts`, change the import to
`import { COMPARE_AND_DELETE, getLimiterStore, READY_TIMEOUT_MS, ready } from "./redis-limiter";`
and append:
```ts
describe("getLimiterStore lock", () => {
  afterEach(() => {
    delete (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis;
  });

  it("stores the owner token with NX and a TTL", async () => {
    const set = vi.fn(async () => "OK");
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      set,
    };
    await expect(getLimiterStore().setIfAbsent("lock", "tok", 30_000)).resolves.toBe(true);
    expect(set).toHaveBeenCalledWith("lock", "tok", "PX", 30_000, "NX");
  });

  it("releases with an atomic compare-and-delete on the owner token", async () => {
    const evalScript = vi.fn(async () => 1);
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      eval: evalScript,
    };
    await expect(getLimiterStore().removeIfEquals("lock", "tok")).resolves.toBe(true);
    expect(evalScript).toHaveBeenCalledWith(COMPARE_AND_DELETE, 1, "lock", "tok");
    evalScript.mockResolvedValueOnce(0);
    await expect(getLimiterStore().removeIfEquals("lock", "tok")).resolves.toBe(false);
  });
});
```

Run: `pnpm --filter @replywise/web test search-limit redis-limiter`
Expected: FAIL — `COMPARE_AND_DELETE` is not exported; `acquireGmailSearchSlot` ignores the token.

- [ ] **Step 6: Implement token locks**

Replace `apps/web/src/lib/search-limit.ts` with:
```ts
import { randomUUID } from "node:crypto";

/** Minimal Redis surface the limiter needs (injectable for tests). */
export interface LimiterStore {
  /** SET key value NX with a TTL; true when this call created the key. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** INCR with a TTL; returns the new value. */
  increment(key: string, ttlMs: number): Promise<number>;
  /** Deletes the key only while it still holds `value` (atomic compare-and-delete). */
  removeIfEquals(key: string, value: string): Promise<boolean>;
}

export const GMAIL_SEARCHES_PER_MINUTE = 30;
/** One search's upper bound; the lock expires by itself if a request dies. */
export const GMAIL_SEARCH_LOCK_MS = 30_000;
const MINUTE_MS = 60_000;

export type GmailSearchSlot = { ok: true; release: () => Promise<void> } | { ok: false };

/** Counts one Gmail request (search or import) in the user's current minute; false over the cap. */
export async function countGmailRequest(
  store: LimiterStore,
  userId: string,
  now: number,
): Promise<boolean> {
  const window = Math.floor(now / MINUTE_MS);
  const count = await store.increment(`rw:gmail-search:count:${userId}:${window}`, 2 * MINUTE_MS);
  return count <= GMAIL_SEARCHES_PER_MINUTE;
}

/**
 * One in-flight Gmail search per user and at most 30 per minute (spec M6 §5.2). The lock holds a
 * random owner token and is released by compare-and-delete (spec M7a §5), so a search that
 * outlived its lock never frees the lock of the search that took over.
 */
export async function acquireGmailSearchSlot(
  store: LimiterStore,
  userId: string,
  now: number,
  token: string = randomUUID(),
): Promise<GmailSearchSlot> {
  const lock = `rw:gmail-search:lock:${userId}`;
  if (!(await store.setIfAbsent(lock, token, GMAIL_SEARCH_LOCK_MS))) return { ok: false };
  const release = async () => {
    await store.removeIfEquals(lock, token);
  };
  let allowed: boolean;
  try {
    allowed = await countGmailRequest(store, userId, now);
  } catch (error) {
    // The count failed closed; do not also lock the user out for GMAIL_SEARCH_LOCK_MS.
    await release().catch(() => undefined);
    throw error;
  }
  if (!allowed) {
    await release();
    return { ok: false };
  }
  return { ok: true, release };
}
```

Replace `apps/web/src/lib/search-limit.testing.ts` with:
```ts
import type { LimiterStore } from "./search-limit";

/** In-memory LimiterStore for unit tests (TTLs are ignored; tests move `now` instead). */
export function memoryStore(): LimiterStore & { keys: Map<string, string | number> } {
  const keys = new Map<string, string | number>();
  return {
    keys,
    async setIfAbsent(key, value) {
      if (keys.has(key)) return false;
      keys.set(key, value);
      return true;
    },
    async increment(key) {
      const current = keys.get(key);
      const next = (typeof current === "number" ? current : 0) + 1;
      keys.set(key, next);
      return next;
    },
    async removeIfEquals(key, value) {
      if (keys.get(key) !== value) return false;
      keys.delete(key);
      return true;
    },
  };
}
```

In `apps/web/src/lib/redis-limiter.ts`:
- add below `READY_TIMEOUT_MS`:
```ts
/** Deletes KEYS[1] only while it holds ARGV[1] (the lock owner's token). */
export const COMPARE_AND_DELETE =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
```
- in `getLimiterStore`, replace the `setIfAbsent` and `remove` methods with:
```ts
    async setIfAbsent(key, value, ttlMs) {
      await ready(redis);
      return (await redis.set(key, value, "PX", ttlMs, "NX")) === "OK";
    },
```
and
```ts
    async removeIfEquals(key, value) {
      await ready(redis);
      return Number(await redis.eval(COMPARE_AND_DELETE, 1, key, value)) === 1;
    },
```
(keep `increment` as it is).

- [ ] **Step 7: Run the web tests and typecheck**

Run: `pnpm --filter @replywise/web test && pnpm typecheck`
Expected: PASS (the search action tests keep passing: they only use `memoryStore` and `slot.release`).

- [ ] **Step 8: Commit**

```bash
pnpm format && pnpm lint
git add packages/db/src/queries/send.ts packages/db/src/queries/send.int.test.ts "apps/web/src/app/(app)/thread/[id]/send-actions.ts" "apps/web/src/app/(app)/thread/[id]/send-actions.test.ts" apps/web/src/lib/search-limit.ts apps/web/src/lib/search-limit.testing.ts apps/web/src/lib/search-limit.test.ts apps/web/src/lib/redis-limiter.ts apps/web/src/lib/redis-limiter.test.ts
git commit -m "fix: make the send limit atomic and release Gmail search locks by owner token" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Per-user AI limits — the count query, the scan and auto-draft

**Files:**
- Modify: `packages/core/src/ai.ts`
- Test: `packages/core/src/ai.test.ts`
- Create: `packages/db/src/queries/ai-limits.ts`, `packages/db/src/queries/ai-limits.int.test.ts`
- Modify: `packages/db/src/index.ts`, `packages/db/src/queries/ai.ts` (`listThreadsPendingClassification` returns `userId`)
- Test: `packages/db/src/queries/ai.int.test.ts`
- Modify: `apps/worker/src/jobs/enqueue-classifications.ts`, `apps/worker/src/jobs/classify-thread.ts`
- Test: `apps/worker/src/classify.int.test.ts`, `apps/worker/src/generation.int.test.ts`

**Interfaces:**
- Produces, from `@replywise/core`:
  - `AI_LIMIT_WINDOW_MS = 3_600_000`
  - `AI_HOURLY_LIMITS: Readonly<Record<AiTask, number>> = { summarize: 30, draft: 30, classify: 300 }`
- Produces, from `@replywise/db`:
  - `countAiRequests(db: DbExecutor, userId: string, task: AiTask, now: Date): Promise<number>` — `ai_usage_events` rows of that user and task with `created_at >= now − 1 h`, plus pending summaries (`summarize`) or pending reply drafts (`draft`) younger than `PENDING_STALE_MS`; `classify` has no in-flight part.
  - `listThreadsPendingClassification` rows gain `userId: string`.
- Worker: the scan enqueues at most `AI_HOURLY_LIMITS.classify − countAiRequests(…, "classify", now)` threads per user per run; auto-draft returns silently when `countAiRequests(…, "draft", now) >= AI_HOURLY_LIMITS.draft`.

- [ ] **Step 1: Write the failing core test**

Append to `packages/core/src/ai.test.ts` (add `AI_HOURLY_LIMITS, AI_LIMIT_WINDOW_MS,` to its `./ai` import):
```ts
describe("AI limits", () => {
  it("allows 30 summaries, 30 drafts and 300 classifications per user per rolling hour", () => {
    expect(AI_HOURLY_LIMITS).toEqual({ summarize: 30, draft: 30, classify: 300 });
    expect(AI_LIMIT_WINDOW_MS).toBe(60 * 60 * 1000);
  });
});
```

Run: `pnpm --filter @replywise/core test`
Expected: FAIL — `AI_HOURLY_LIMITS` is not exported.

- [ ] **Step 2: Add the constants**

Append to `packages/core/src/ai.ts`:
```ts
/** Rolling window of the per-user AI limits (spec M7a §2). */
export const AI_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/**
 * AI calls per user per rolling hour, by task: recorded usage plus requests still in flight.
 * Summarize and draft count user clicks (draft also counts auto-draft); classify is the scan.
 */
export const AI_HOURLY_LIMITS: Readonly<Record<AiTask, number>> = {
  summarize: 30,
  draft: 30,
  classify: 300,
};
```

Run: `pnpm --filter @replywise/core test`
Expected: PASS.

- [ ] **Step 3: Write the failing count-query tests**

Create `packages/db/src/queries/ai-limits.int.test.ts`:
```ts
import type { AiTask } from "@replywise/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { aiUsageEvents, replyDrafts, threadSummaries } from "../schema/ai";
import { insertMailAccount, insertThread, insertUser, resetTestDb, setupTestDb } from "../testing";
import { countAiRequests } from "./ai-limits";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

const NOW = new Date("2026-11-30T12:00:00Z");
const MIN = 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

async function usage(userId: string, task: AiTask, createdAt: Date) {
  await db.insert(aiUsageEvents).values({
    userId,
    mailAccountId: null,
    task,
    aiProvider: "anthropic",
    model: "claude-opus-5-5",
    inputTokens: 1,
    outputTokens: 1,
    createdAt,
  });
}

describe("countAiRequests", () => {
  it("counts one user's usage of one task in the rolling hour", async () => {
    const alice = await insertUser(db);
    const bob = await insertUser(db);
    await usage(alice.id, "summarize", at(-10 * MIN));
    await usage(alice.id, "summarize", at(-59 * MIN));
    await usage(alice.id, "summarize", at(-61 * MIN)); // outside the window
    await usage(alice.id, "draft", at(-5 * MIN));
    await usage(bob.id, "summarize", at(-5 * MIN));
    expect(await countAiRequests(db, alice.id, "summarize", NOW)).toBe(2);
    expect(await countAiRequests(db, alice.id, "draft", NOW)).toBe(1);
    expect(await countAiRequests(db, alice.id, "classify", NOW)).toBe(0);
    expect(await countAiRequests(db, bob.id, "summarize", NOW)).toBe(1);
  });

  it("adds fresh in-flight summaries and drafts, never stale, finished or foreign ones", async () => {
    const alice = await insertUser(db);
    const bob = await insertUser(db);
    const box = await insertMailAccount(db, alice.id);
    const bobBox = await insertMailAccount(db, bob.id);
    const t1 = await insertThread(db, box.id);
    const t2 = await insertThread(db, box.id);
    const t3 = await insertThread(db, box.id);
    const bobThread = await insertThread(db, bobBox.id);
    await db.insert(threadSummaries).values([
      { threadId: t1.id, status: "pending", requestedAt: at(-1 * MIN) },
      { threadId: t2.id, status: "pending", requestedAt: at(-10 * MIN) }, // stale (> 5 min)
      { threadId: t3.id, status: "ready", requestedAt: at(-1 * MIN) },
      { threadId: bobThread.id, status: "pending", requestedAt: at(-1 * MIN) },
    ]);
    const draft = (status: "pending" | "generated", createdAt: Date) => ({
      threadId: t1.id,
      userId: alice.id,
      tone: "professional" as const,
      bodyCiphertext: Buffer.from("b"),
      status,
      aiProvider: "anthropic" as const,
      model: "claude-opus-5-5",
      createdAt,
    });
    await db
      .insert(replyDrafts)
      .values([
        draft("pending", at(-1 * MIN)),
        draft("pending", at(-10 * MIN)),
        draft("generated", at(-1 * MIN)),
      ]);
    await usage(alice.id, "summarize", at(-2 * MIN));
    expect(await countAiRequests(db, alice.id, "summarize", NOW)).toBe(2);
    expect(await countAiRequests(db, alice.id, "draft", NOW)).toBe(1);
    expect(await countAiRequests(db, alice.id, "classify", NOW)).toBe(0);
    expect(await countAiRequests(db, bob.id, "summarize", NOW)).toBe(1);
    expect(await countAiRequests(db, bob.id, "draft", NOW)).toBe(0);
  });
});
```

Run: `pnpm --filter @replywise/db test:int src/queries/ai-limits.int.test.ts`
Expected: FAIL — cannot resolve `./ai-limits`.

- [ ] **Step 4: Implement `countAiRequests`**

Create `packages/db/src/queries/ai-limits.ts`:
```ts
import { AI_LIMIT_WINDOW_MS, type AiTask } from "@replywise/core";
import { type SQL, sql } from "drizzle-orm";
import type { DbExecutor } from "../client";
import { aiUsageEvents, replyDrafts, threadSummaries } from "../schema/ai";
import { mailAccounts, threads } from "../schema/mail";
import { PENDING_STALE_MS } from "./generation";

/**
 * AI calls of one user and task in the rolling hour (spec M7a §2): recorded usage events plus
 * requests still in flight — fresh pending summaries for `summarize`, fresh pending reply drafts
 * for `draft` (stale ones, older than PENDING_STALE_MS, no longer block anything). `classify` has
 * no pending rows. The web actions and the worker compare it with AI_HOURLY_LIMITS[task].
 */
export async function countAiRequests(
  db: DbExecutor,
  userId: string,
  task: AiTask,
  now: Date,
): Promise<number> {
  const since = new Date(now.getTime() - AI_LIMIT_WINDOW_MS).toISOString();
  const pendingSince = new Date(now.getTime() - PENDING_STALE_MS).toISOString();
  let inFlight: SQL = sql`0`;
  if (task === "summarize") {
    inFlight = sql`(
      select count(*) from ${threadSummaries} s
      join ${threads} t on t.id = s.thread_id
      join ${mailAccounts} ma on ma.id = t.mail_account_id
      where ma.user_id = ${userId} and s.status = 'pending'
        and s.requested_at >= ${pendingSince}::timestamptz
    )`;
  } else if (task === "draft") {
    inFlight = sql`(
      select count(*) from ${replyDrafts} d
      where d.user_id = ${userId} and d.status = 'pending'
        and d.created_at >= ${pendingSince}::timestamptz
    )`;
  }
  const rows = await db.execute<{ n: number }>(sql`
    select ((
      select count(*) from ${aiUsageEvents} e
      where e.user_id = ${userId} and e.task = ${task}::ai_task
        and e.created_at >= ${since}::timestamptz
    ) + ${inFlight})::int as n
  `);
  return Number([...rows][0]?.n ?? 0);
}
```

In `packages/db/src/index.ts`, add after `export * from "./queries/ai";`:
```ts
export * from "./queries/ai-limits";
```

Run: `pnpm --filter @replywise/db test:int src/queries/ai-limits.int.test.ts`
Expected: PASS.

- [ ] **Step 5: Return the owner from the classification scan (tests first)**

In `packages/db/src/queries/ai.int.test.ts` every expected scan row gains `userId: alice.id`:
- In "lists recent inbox threads of users with a valid key…": replace
```ts
        threadId: fresh.thread.id,
        latestMessageId: fresh.message.id,
```
with
```ts
        threadId: fresh.thread.id,
        userId: alice.id,
        latestMessageId: fresh.message.id,
```
and replace
```ts
        threadId: fresh.thread.id,
        latestMessageId: reply.id,
```
with
```ts
        threadId: fresh.thread.id,
        userId: alice.id,
        latestMessageId: reply.id,
```
- In "never returns Other threads…": replace
```ts
      { threadId: replied.id, latestMessageId: latest.id, credentialVersion: expect.any(Number) },
```
with
```ts
      {
        threadId: replied.id,
        userId: alice.id,
        latestMessageId: latest.id,
        credentialVersion: expect.any(Number),
      },
```
- In "only includes users with a valid key" (two identical blocks — edit both, e.g. with replace-all): replace
```ts
        threadId: a.thread.id,
        latestMessageId: a.message.id,
```
with
```ts
        threadId: a.thread.id,
        userId: alice.id,
        latestMessageId: a.message.id,
```

Run: `pnpm --filter @replywise/db test:int src/queries/ai.int.test.ts`
Expected: FAIL — rows have no `userId`.

In `packages/db/src/queries/ai.ts`, in `listThreadsPendingClassification`:
- change the return type to `Promise<Array<{ threadId: string; userId: string; latestMessageId: string; credentialVersion: number }>>`
- change the `db.execute` row type to `{ thread_id: string; user_id: string; latest_message_id: string; credential_version: string }`
- change the first select line to `select t.id as thread_id, ma.user_id as user_id, latest.id as latest_message_id,`
- change the mapping to:
```ts
  return [...rows].map((r) => ({
    threadId: r.thread_id,
    userId: r.user_id,
    latestMessageId: r.latest_message_id,
    credentialVersion: Number(r.credential_version),
  }));
```
- append to its doc comment: "Each row names the owner, so the scan can apply the per-user limit (spec M7a §2)."

Run: `pnpm --filter @replywise/db test:int src/queries/ai.int.test.ts`
Expected: PASS.

- [ ] **Step 6: Write the failing worker tests**

In `apps/worker/src/classify.int.test.ts`:
- add `aiUsageEvents,` to the `@replywise/db` import list (first entry) and `import { AI_HOURLY_LIMITS } from "@replywise/core";` at the top.
- append inside `describe("enqueueClassificationsHandler", …)`:
```ts
  it("skips users at the hourly classify limit and keeps other users going", async () => {
    const { db } = handle;
    const { alice } = await seed();
    const bob = await insertUser(db, { name: "Bob" });
    const bobBox = await insertMailAccount(db, bob.id, { emailAddress: "bob@gmail.com" });
    const bobThread = await insertThread(db, bobBox.id, {
      providerLabels: ["INBOX"],
      lastMessageAt: new Date(Date.now() - HOUR_MS),
    });
    await insertMessage(db, bobThread.id, bobBox.id, { sentAt: new Date(Date.now() - HOUR_MS) });
    await saveAiCredential(db, {
      userId: bob.id,
      keyCiphertext: Buffer.from("ct"),
      keyHint: "bbbb",
      status: "valid",
      lastValidatedAt: new Date(),
    });
    await db.insert(aiUsageEvents).values(
      Array.from({ length: AI_HOURLY_LIMITS.classify }, () => ({
        userId: alice.id,
        mailAccountId: null,
        task: "classify" as const,
        aiProvider: "anthropic" as const,
        model: "claude-opus-5-5",
        inputTokens: 1,
        outputTokens: 1,
      })),
    );
    const threadIds: string[] = [];
    const queue = {
      async enqueue(_name: string, payload: { threadId: string }) {
        threadIds.push(payload.threadId);
      },
    } as unknown as JobQueue;
    await enqueueClassificationsHandler({ db, queue, logger })({}, ctx);
    expect(threadIds).toEqual([bobThread.id]);
  });
```

In `apps/worker/src/generation.int.test.ts`:
- add `aiUsageEvents,` to the `@replywise/db` import list (first entry) and `import { AI_HOURLY_LIMITS } from "@replywise/core";` at the top.
- append inside `describe("auto-draft in classifyThreadHandler", …)`:
```ts
  it("skips auto-draft silently when the user is at the hourly draft limit", async () => {
    const { db } = handle;
    const s = await seed();
    await setAutoDraft(db, s.user.id, s.account.id, true);
    await db.insert(aiUsageEvents).values(
      Array.from({ length: AI_HOURLY_LIMITS.draft }, () => ({
        userId: s.user.id,
        mailAccountId: null,
        task: "draft" as const,
        aiProvider: "anthropic" as const,
        model: "claude-opus-5-5",
        inputTokens: 1,
        outputTokens: 1,
      })),
    );
    const { queue, enqueued } = fakeQueue();
    await classifyThreadHandler({
      db,
      encryptor,
      ai: createFakeAiProvider(needsReply),
      logger,
      queue,
    })({ threadId: s.thread.id, messageId: s.m1.id }, ctx);
    expect(enqueued).toHaveLength(0);
    expect(await db.select().from(replyDrafts)).toHaveLength(0); // no failed row either
    expect(await db.select().from(threadInsights)).toHaveLength(1); // classification still stored
  });
```

Run: `pnpm --filter @replywise/worker test:int src/classify.int.test.ts src/generation.int.test.ts`
Expected: FAIL — Alice's thread is enqueued; a pending draft is created.

- [ ] **Step 7: Apply the limits in the worker**

Replace `apps/worker/src/jobs/enqueue-classifications.ts` with:
```ts
import { AI_HOURLY_LIMITS } from "@replywise/core";
import { countAiRequests, type Db, listThreadsPendingClassification } from "@replywise/db";
import type { Logger } from "@replywise/observability";
import type { JobQueue } from "@replywise/queue";

/** User decision (2026-11-23): classify inbox threads whose last message is within 7 days. */
export const CLASSIFY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const CLASSIFY_SCAN_LIMIT = 200;

export function enqueueClassificationsHandler(deps: {
  db: Db;
  queue: JobQueue;
  logger: Logger;
  now?: () => Date;
}) {
  return async (_payload?: unknown, _context?: unknown): Promise<void> => {
    const now = deps.now?.() ?? new Date();
    const pending = await listThreadsPendingClassification(
      deps.db,
      new Date(now.getTime() - CLASSIFY_WINDOW_MS),
      CLASSIFY_SCAN_LIMIT,
    );
    // Per-user hourly classify budget (spec M7a §2). A user at the limit is skipped this run;
    // their threads stay unclassified and are picked up once the window frees.
    const budget = new Map<string, number>();
    let enqueued = 0;
    let skipped = 0;
    for (const { threadId, userId, latestMessageId, credentialVersion } of pending) {
      const left =
        budget.get(userId) ??
        AI_HOURLY_LIMITS.classify - (await countAiRequests(deps.db, userId, "classify", now));
      if (left <= 0) {
        budget.set(userId, 0);
        skipped += 1;
        continue;
      }
      budget.set(userId, left - 1);
      // BullMQ custom ids cannot contain ":". One job per (thread, newest message): a failed
      // job is not retried by the scan, and a new message or a re-saved key gets a new id.
      await deps.queue.enqueue(
        "thread.classify",
        { threadId, messageId: latestMessageId },
        { jobId: `classify_${threadId}_${latestMessageId}_${credentialVersion}` },
      );
      enqueued += 1;
    }
    if (enqueued > 0 || skipped > 0) {
      deps.logger.info({ enqueued, skipped }, "classifications enqueued");
    }
  };
}
```

In `apps/worker/src/jobs/classify-thread.ts`:
- change `import { deriveCategory } from "@replywise/core";` to `import { AI_HOURLY_LIMITS, deriveCategory } from "@replywise/core";`
- add `countAiRequests,` to the `@replywise/db` import list (first entry)
- in `autoDraft`, after `if (await hasDraftForMessage(deps.db, threadId, messageId)) return;` insert:
```ts
  // Over the hourly draft limit (spec M7a §2): skip silently, no failed row. The insight is kept.
  if ((await countAiRequests(deps.db, userId, "draft", new Date())) >= AI_HOURLY_LIMITS.draft) {
    deps.logger.info({ threadId }, "auto-draft skipped (hourly limit)");
    return;
  }
```

- [ ] **Step 8: Run the tests**

Run: `pnpm --filter @replywise/worker test:int src/classify.int.test.ts src/generation.int.test.ts && pnpm --filter @replywise/sync test:int && pnpm typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
pnpm format && pnpm lint
git add packages/core/src/ai.ts packages/core/src/ai.test.ts packages/db/src/queries/ai-limits.ts packages/db/src/queries/ai-limits.int.test.ts packages/db/src/index.ts packages/db/src/queries/ai.ts packages/db/src/queries/ai.int.test.ts apps/worker/src/jobs/enqueue-classifications.ts apps/worker/src/jobs/classify-thread.ts apps/worker/src/classify.int.test.ts apps/worker/src/generation.int.test.ts
git commit -m "feat: count AI requests per user and hour and apply the limit to the scan and auto-draft" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Per-user AI limits — Summarize and Generate in the web app

**Files:**
- Modify: `apps/web/src/lib/draft-messages.ts`
- Modify: `apps/web/src/app/(app)/thread/[id]/actions.ts`
- Test: `apps/web/src/app/(app)/thread/[id]/actions.test.ts`
- Create: `apps/web/src/components/thread/summarize-form.tsx`, `apps/web/src/components/thread/generate-form.tsx`
- Modify: `apps/web/src/components/thread/summary-panel.tsx`, `apps/web/src/components/thread/reply-composer.tsx`
- Modify: `apps/web/e2e/seed.ts` (`usage` helper)
- Test: `apps/web/e2e/drafts.spec.ts`

**Interfaces:**
- Consumes: `countAiRequests` and `AI_HOURLY_LIMITS` (Task 3).
- Produces (in `apps/web/src/lib/draft-messages.ts`):
  - `type AiActionErrorCode = "ai_rate_limited"` (Task 9 adds `"queue_unavailable"`)
  - `interface AiActionState { error: AiActionErrorCode | null }`, `AI_ACTION_IDLE: AiActionState`
  - `AI_RATE_LIMITED_MESSAGE = "Hourly limit for this action reached — try again later"`
- `summarizeThreadAction(formData: FormData): Promise<AiActionState>` and `generateDraftAction(formData: FormData): Promise<AiActionState>` (were `Promise<void>`); used through `useActionState` by the new client forms.
- e2e seed: `usage(userEmail: string, task: "classify" | "summarize" | "draft", count: number): Promise<void>`.

- [ ] **Step 1: Add the result type and copy**

Append to `apps/web/src/lib/draft-messages.ts`:
```ts
/** Result of the Summarize and Generate actions (spec M7a §2). */
export type AiActionErrorCode = "ai_rate_limited";

export interface AiActionState {
  error: AiActionErrorCode | null;
}

export const AI_ACTION_IDLE: AiActionState = { error: null };

export const AI_RATE_LIMITED_MESSAGE = "Hourly limit for this action reached — try again later";
```

- [ ] **Step 2: Write the failing action tests**

In `apps/web/src/app/(app)/thread/[id]/actions.test.ts`:
- add `countAiRequests: vi.fn(),` to `dbMocks` (first entry) and `dbMocks.countAiRequests.mockResolvedValue(0);` to `beforeEach`.
- in "marks the summary failed with a fixed code when enqueue throws, without throwing" change `.resolves.toBeUndefined()` to `.resolves.toEqual({ error: null })`.
- in "marks the draft failed with a fixed code when enqueue throws, without throwing" change `.resolves.toBeUndefined()` to `.resolves.toEqual({ error: null })`.
- append inside `describe("summarizeThreadAction", …)`:
```ts
  it("refuses at the hourly limit without writing or enqueueing anything", async () => {
    dbMocks.countAiRequests.mockResolvedValue(30);
    await expect(summarizeThreadAction(form({ threadId: THREAD_ID }))).resolves.toEqual({
      error: "ai_rate_limited",
    });
    expect(dbMocks.countAiRequests).toHaveBeenCalledWith(
      {},
      "user-1",
      "summarize",
      expect.any(Date),
    );
    expect(dbMocks.requestSummary).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("summarizes below the limit", async () => {
    dbMocks.countAiRequests.mockResolvedValue(29);
    await expect(summarizeThreadAction(form({ threadId: THREAD_ID }))).resolves.toEqual({
      error: null,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
```
- append inside `describe("generateDraftAction", …)`:
```ts
  it("refuses at the hourly limit without creating a draft or enqueueing", async () => {
    dbMocks.countAiRequests.mockResolvedValue(30);
    await expect(generateDraftAction(form({ threadId: THREAD_ID }))).resolves.toEqual({
      error: "ai_rate_limited",
    });
    expect(dbMocks.countAiRequests).toHaveBeenCalledWith({}, "user-1", "draft", expect.any(Date));
    expect(dbMocks.createPendingDraft).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
```

Run: `pnpm --filter @replywise/web test actions.test`
(This also runs the search actions tests, which keep passing.)
Expected: FAIL — the thread actions resolve to `undefined`.

- [ ] **Step 3: Implement the limit in the actions**

In `apps/web/src/app/(app)/thread/[id]/actions.ts`:
- change the core import to `import { AI_HOURLY_LIMITS, DEFAULT_AI_MODELS, REPLY_TONES, type ReplyTone } from "@replywise/core";`
- add `countAiRequests,` to the `@replywise/db` import list (alphabetical)
- add `import { AI_ACTION_IDLE, type AiActionState } from "@/lib/draft-messages";` after the `@/lib/draft-body` import
- add below `hasValidKey`:
```ts
/** Per-user hourly AI limit (spec M7a §2), checked before anything is written or enqueued. */
async function overAiLimit(userId: string, task: "summarize" | "draft"): Promise<boolean> {
  return (await countAiRequests(getDb(), userId, task, new Date())) >= AI_HOURLY_LIMITS[task];
}
```
- replace `summarizeThreadAction` with:
```ts
export async function summarizeThreadAction(formData: FormData): Promise<AiActionState> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  if (!threadId || !(await hasValidKey(user.id))) return AI_ACTION_IDLE;
  if (await overAiLimit(user.id, "summarize")) return { error: "ai_rate_limited" };
  const now = new Date();
  // False while a fresh pending request exists: no second paid call.
  if (await requestSummary(getDb(), threadId, now)) {
    try {
      await getQueue().enqueue(
        "thread.summarize",
        { threadId },
        { jobId: `summarize_${threadId}_${now.getTime()}` },
      );
    } catch {
      await failSummary(getDb(), threadId, "internal");
    }
  }
  revalidatePath(`/thread/${threadId}`);
  return AI_ACTION_IDLE;
}
```
- replace `generateDraftAction` with:
```ts
export async function generateDraftAction(formData: FormData): Promise<AiActionState> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  if (!threadId || !(await hasValidKey(user.id))) return AI_ACTION_IDLE;
  if (await hasFreshPendingDraft(getDb(), user.id, threadId, new Date())) return AI_ACTION_IDLE;
  // A confirmed send of this thread is running: no regenerate until it ends (spec M6 §2.1).
  if (await hasActiveSend(getDb(), user.id, threadId)) return AI_ACTION_IDLE;
  if (await overAiLimit(user.id, "draft")) return { error: "ai_rate_limited" };
  const prefs = await getWritingPreferences(getDb(), user.id);
  const toneValue = field(formData, "tone");
  const tone: ReplyTone = (REPLY_TONES as readonly string[]).includes(toneValue)
    ? (toneValue as ReplyTone)
    : prefs.defaultTone;
  const instructions = field(formData, "instructions").trim().slice(0, MAX_INSTRUCTIONS) || null;
  let draftId: string;
  try {
    draftId = await createPendingDraft(getDb(), {
      threadId,
      userId: user.id,
      tone,
      instructions,
      // The message being answered: pinned now so newer mail does not change the reply target.
      forMessageId: await latestInboundMessageId(getDb(), user.id, threadId),
      // Placeholder, never decrypted: completeDraft replaces it (AAD is per draft id, unknown before insert).
      placeholderCiphertext: await getEncryptor().encrypt("", aad.replyDraft("pending")),
      aiProvider: "anthropic",
      model: prefs.generationModel || DEFAULT_AI_MODELS.generation,
    });
  } catch (error) {
    // Ownership was checked above, so this is unreachable in practice.
    if (error instanceof Error && error.message === "thread_not_owned") return AI_ACTION_IDLE;
    throw error;
  }
  try {
    await getQueue().enqueue("draft.generate", { draftId }, { jobId: `draft_${draftId}` });
  } catch {
    await failDraft(getDb(), draftId, "internal");
  }
  revalidatePath(`/thread/${threadId}`);
  return AI_ACTION_IDLE;
}
```

Run: `pnpm --filter @replywise/web test actions.test`
Expected: PASS.

- [ ] **Step 4: Client forms that show the limit**

Create `apps/web/src/components/thread/summarize-form.tsx`:
```tsx
"use client";

import { useActionState } from "react";
import { summarizeThreadAction } from "@/app/(app)/thread/[id]/actions";
import { Button } from "@/components/ui/button";
import { AI_ACTION_IDLE, AI_RATE_LIMITED_MESSAGE, type AiActionState } from "@/lib/draft-messages";

/** Summarize button; explains the hourly limit when the action refuses (spec M7a §2). */
export function SummarizeForm({ threadId, label }: { threadId: string; label: string }) {
  const [state, formAction, pending] = useActionState(
    (_previous: AiActionState, formData: FormData) => summarizeThreadAction(formData),
    AI_ACTION_IDLE,
  );
  return (
    <form action={formAction} className="flex flex-col items-start gap-2">
      <input type="hidden" name="threadId" value={threadId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {label}
      </Button>
      {state.error === "ai_rate_limited" ? (
        <p role="alert" className="text-sm text-destructive">
          {AI_RATE_LIMITED_MESSAGE}
        </p>
      ) : null}
    </form>
  );
}
```

Create `apps/web/src/components/thread/generate-form.tsx`:
```tsx
"use client";

import { REPLY_TONE_META, REPLY_TONES, type ReplyTone } from "@replywise/core";
import { useActionState } from "react";
import { generateDraftAction } from "@/app/(app)/thread/[id]/actions";
import { Button } from "@/components/ui/button";
import { AI_ACTION_IDLE, AI_RATE_LIMITED_MESSAGE, type AiActionState } from "@/lib/draft-messages";

/** Tone, instructions and Generate; explains the hourly limit when the action refuses. */
export function GenerateForm({
  threadId,
  defaultTone,
  regenerate,
}: {
  threadId: string;
  defaultTone: ReplyTone;
  regenerate: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    (_previous: AiActionState, formData: FormData) => generateDraftAction(formData),
    AI_ACTION_IDLE,
  );
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="threadId" value={threadId} />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="reply-tone" className="text-sm text-muted-foreground">
          Tone
        </label>
        <select
          id="reply-tone"
          name="tone"
          defaultValue={defaultTone}
          className="h-8 rounded-lg border border-border bg-background px-2 text-sm"
        >
          {REPLY_TONES.map((tone) => (
            <option key={tone} value={tone}>
              {REPLY_TONE_META[tone].label}
            </option>
          ))}
        </select>
      </div>
      <label htmlFor="reply-instructions" className="sr-only">
        Instructions (optional)
      </label>
      <textarea
        id="reply-instructions"
        name="instructions"
        maxLength={2000}
        rows={2}
        placeholder="Instructions (optional), e.g. suggest Thursday afternoon"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {regenerate ? "Regenerate" : "Generate reply"}
        </Button>
      </div>
      {state.error === "ai_rate_limited" ? (
        <p role="alert" className="text-sm text-destructive">
          {AI_RATE_LIMITED_MESSAGE}
        </p>
      ) : null}
    </form>
  );
}
```

In `apps/web/src/components/thread/summary-panel.tsx`:
- replace the imports `import { summarizeThreadAction } from "@/app/(app)/thread/[id]/actions";` and `import { Button } from "@/components/ui/button";` with `import { SummarizeForm } from "@/components/thread/summarize-form";`
- delete the local `function SummarizeForm(…) { … }`.

In `apps/web/src/components/thread/reply-composer.tsx`:
- change the first import to `import type { ReplyTone } from "@replywise/core";`
- remove `generateDraftAction,` from the `@/app/(app)/thread/[id]/actions` import
- add `import { GenerateForm } from "@/components/thread/generate-form";` after the `LocalTime` import
- delete the local `function GenerateForm(…) { … }` (the `<GenerateForm threadId=… defaultTone=… regenerate=… />` usage stays unchanged).

Run: `pnpm --filter @replywise/web test && pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 5: e2e for the limit copy**

In `apps/web/e2e/seed.ts`:
- add `aiUsageEvents,` to the `@replywise/db` import list (first entry)
- in the type of the `fn` argument, add after the `gmailMailbox` member:
```ts
    usage: (
      userEmail: string,
      task: "classify" | "summarize" | "draft",
      count: number,
    ) => Promise<void>;
```
- in the object passed to `fn`, add before `async gmailMailbox(userEmail) {`:
```ts
      async usage(userEmail, task, count) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        await db.insert(aiUsageEvents).values(
          Array.from({ length: count }, () => ({
            userId: user.id,
            mailAccountId: null,
            task,
            aiProvider: "anthropic" as const,
            model: "claude-opus-5-5",
            inputTokens: 1,
            outputTokens: 1,
          })),
        );
      },
```

Append to `apps/web/e2e/drafts.spec.ts`:
```ts
test("Summarize and Generate explain the hourly limit and start nothing", async ({ page }) => {
  const { email, threadId } = await setup(page);
  await withSeed(async (seed) => {
    await seed.usage(email, "summarize", 30);
    await seed.usage(email, "draft", 30);
  });
  await page.goto(`/thread/${threadId}`);
  const panel = page.getByRole("region", { name: "Thread summary" });
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(alert(panel, "Hourly limit for this action reached")).toBeVisible();
  await expect(status(panel, "Summarizing")).toHaveCount(0);

  const composer = page.getByRole("region", { name: "Reply" });
  await composer.getByRole("button", { name: "Generate reply" }).click();
  await expect(alert(composer, "Hourly limit for this action reached")).toBeVisible();
  await expect(status(composer, "Writing a reply")).toHaveCount(0);
});
```

Run: `pnpm --filter @replywise/web e2e drafts.spec.ts --workers=1 --reporter=line`
Expected: PASS (all drafts tests, including "clicking Summarize shows the pending state" and "Generate reply creates a pending draft").

- [ ] **Step 6: Commit**

```bash
pnpm format && pnpm lint
git add apps/web/src/lib/draft-messages.ts "apps/web/src/app/(app)/thread/[id]/actions.ts" "apps/web/src/app/(app)/thread/[id]/actions.test.ts" apps/web/src/components/thread/summarize-form.tsx apps/web/src/components/thread/generate-form.tsx apps/web/src/components/thread/summary-panel.tsx apps/web/src/components/thread/reply-composer.tsx apps/web/e2e/seed.ts apps/web/e2e/drafts.spec.ts
git commit -m "feat(web): refuse Summarize and Generate over the hourly AI limit with ai_rate_limited" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Nonce-based CSP

**Files:**
- Modify: `apps/web/src/lib/security-headers.ts`
- Test: `apps/web/src/lib/security-headers.test.ts`
- Modify: `apps/web/src/proxy.ts`
- Create: `apps/web/src/proxy.test.ts`
- Modify: `apps/web/next.config.ts`, `apps/web/src/app/layout.tsx`
- Create: `apps/web/e2e/security.spec.ts`

**Interfaces:**
- Produces (in `apps/web/src/lib/security-headers.ts`):
  - `createNonce(): string` — 16 random bytes, base64 (24 characters).
  - `contentSecurityPolicy(nonce: string, isProduction: boolean): string`
  - `API_CONTENT_SECURITY_POLICY: string` — for `/api/*` responses (the proxy does not run there).
  - `securityHeaders(isProduction: boolean): Header[]` — no longer contains `Content-Security-Policy`.
- `proxy(request)` sets `Content-Security-Policy` on every response it returns and forwards `x-nonce` plus `Content-Security-Policy` on the request for `next`/`notFound` decisions.

**How the nonce reaches the HTML (Next 16.4, `node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`):** Next parses `'nonce-…'` from the *request's* `Content-Security-Policy` header and adds it to its framework scripts and inline flight data; for postponed (dynamic) parts of a prerendered shell the resume emits the bootstrap with that nonce (`build/templates/app-page-runtime.js`). Our only own inline script is next-themes' theme script, which takes a `nonce` prop read from `x-nonce` via `headers()`. That read sits in a `<Suspense>` in the root layout, so **every page now renders per request** (nothing in the app relies on a fully static page; the routes already read the session inside Suspense).

- [ ] **Step 1: Write the failing header tests**

Replace `apps/web/src/lib/security-headers.test.ts` with:
```ts
import { describe, expect, it } from "vitest";
import {
  API_CONTENT_SECURITY_POLICY,
  contentSecurityPolicy,
  createNonce,
  securityHeaders,
} from "./security-headers";

const asMap = (isProduction: boolean) =>
  Object.fromEntries(securityHeaders(isProduction).map((h) => [h.key, h.value]));
const scriptSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";

describe("securityHeaders", () => {
  it("forbids framing and MIME sniffing in every environment", () => {
    for (const headers of [asMap(true), asMap(false)]) {
      expect(headers["X-Frame-Options"]).toBe("DENY");
      expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  it("enables HSTS only in production and leaves the page CSP to the proxy", () => {
    expect(asMap(true)["Strict-Transport-Security"]).toMatch(/max-age=\d+/);
    expect(asMap(false)["Strict-Transport-Security"]).toBeUndefined();
    expect(asMap(true)["Content-Security-Policy"]).toBeUndefined();
  });
});

describe("contentSecurityPolicy", () => {
  it("runs scripts only by nonce with strict-dynamic, never unsafe-inline", () => {
    for (const isProduction of [true, false]) {
      const csp = contentSecurityPolicy("abc123+/==", isProduction);
      expect(scriptSrc(csp)).toContain("'nonce-abc123+/=='");
      expect(scriptSrc(csp)).toContain("'strict-dynamic'");
      expect(scriptSrc(csp)).not.toContain("'unsafe-inline'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("form-action 'self'");
    }
  });

  it("only allows eval and websockets in development", () => {
    expect(contentSecurityPolicy("n", false)).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("n", false)).toContain("connect-src 'self' ws: wss:");
    expect(contentSecurityPolicy("n", true)).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("n", true)).toContain("connect-src 'self';");
  });

  it("allows nothing on API responses", () => {
    expect(API_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });
});

describe("createNonce", () => {
  it("returns a fresh base64 value of 16 random bytes each time", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(a).not.toBe(b);
  });
});
```

Create `apps/web/src/proxy.test.ts`:
```ts
// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const nonceOf = (csp: string | null) => /'nonce-([^']+)'/.exec(csp ?? "")?.[1];

describe("proxy CSP", () => {
  it("sends a fresh nonce CSP and forwards the same nonce to Next on the request", () => {
    const first = proxy(new NextRequest("http://localhost:3000/sign-in"));
    const second = proxy(new NextRequest("http://localhost:3000/sign-in"));
    const csp = first.headers.get("content-security-policy");
    const nonce = nonceOf(csp);
    expect(nonce).toBeTruthy();
    expect(nonceOf(second.headers.get("content-security-policy"))).not.toBe(nonce);
    // NextResponse.next({ request: { headers } }) carries overridden request headers this way.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("puts the CSP on redirects too", () => {
    const response = proxy(new NextRequest("http://localhost:3000/inbox"));
    expect(response.status).toBe(307);
    expect(response.headers.get("content-security-policy")).toContain("'strict-dynamic'");
  });
});
```

Run: `pnpm --filter @replywise/web test security-headers proxy`
Expected: FAIL — `createNonce`/`contentSecurityPolicy` are not exported; the proxy sets no CSP.

- [ ] **Step 2: Implement the header builder**

Replace `apps/web/src/lib/security-headers.ts` with:
```ts
export interface Header {
  key: string;
  value: string;
}

/** Per-request CSP nonce: 16 random bytes, base64. Works in the Node and edge runtimes. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Page CSP (spec M7a §3.1). Scripts run only with this request's nonce; 'strict-dynamic' lets
 * them load Next's chunks. No 'unsafe-inline' for scripts. Development keeps 'unsafe-eval'
 * (React's debug stacks) and websockets (HMR). The other directives are unchanged from M6.
 */
export function contentSecurityPolicy(nonce: string, isProduction: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isProduction ? "" : " ws: wss:"}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/** CSP for API responses, which proxy.ts never sees: nothing may render, run or frame them. */
export const API_CONTENT_SECURITY_POLICY =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** Headers for every response. The page CSP is set per request by proxy.ts (it needs a nonce). */
export function securityHeaders(isProduction: boolean): Header[] {
  const headers: Header[] = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
  ];
  if (isProduction) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }
  return headers;
}
```

In `apps/web/next.config.ts`:
- change the import to `import { API_CONTENT_SECURITY_POLICY, securityHeaders } from "./src/lib/security-headers";`
- replace the `headers()` function with:
```ts
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(process.env.NODE_ENV === "production") },
      {
        source: "/api/:path*",
        headers: [{ key: "Content-Security-Policy", value: API_CONTENT_SECURITY_POLICY }],
      },
    ];
  },
```

- [ ] **Step 3: Implement the proxy**

Replace `apps/web/src/proxy.ts` with:
```ts
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { routeDecision } from "@/lib/route-guard";
import { contentSecurityPolicy, createNonce } from "@/lib/security-headers";

export function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "production");
  // Next.js reads the nonce from the request's CSP header and puts it on its own scripts;
  // x-nonce is for our components (the theme script). See the Next.js CSP guide.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const decision = routeDecision(request.nextUrl.pathname, getSessionCookie(request) !== null);
  let response: NextResponse;
  switch (decision.type) {
    case "redirect":
      response = NextResponse.redirect(new URL(decision.to, request.url));
      break;
    case "notFound":
      response = NextResponse.rewrite(new URL("/not-found-page", request.url), {
        status: 404,
        request: { headers: requestHeaders },
      });
      break;
    default:
      response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Everything except API routes, Next internals and static files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"],
};
```

- [ ] **Step 4: Give the theme script the nonce**

Replace `apps/web/src/app/layout.tsx` with:
```tsx
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { type ReactNode, Suspense } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Replywise", template: "%s · Replywise" },
  description: "Your inbox, triaged. Replies drafted. Nothing sent without you.",
};

/**
 * Reads this request's CSP nonce (set by proxy.ts) for next-themes' inline script. Reading
 * headers() makes every page render per request, which a nonce CSP requires (spec M7a §3.1).
 */
async function NoncedThemeProvider({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce");
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...(nonce ? { nonce } : {})}
    >
      {children}
    </ThemeProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">
        <Suspense fallback={null}>
          <NoncedThemeProvider>{children}</NoncedThemeProvider>
        </Suspense>
      </body>
    </html>
  );
}
```

- [ ] **Step 5: Run the unit tests and the build**

Run: `pnpm --filter @replywise/web test && pnpm typecheck && pnpm --filter @replywise/web build`
Expected: PASS; the build finishes without "Uncached data was accessed outside of `<Suspense>`" errors.

- [ ] **Step 6: e2e — the header and a working app under it**

Create `apps/web/e2e/security.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

const scriptSrc = (csp: string) =>
  csp
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("script-src")) ?? "";

test("pages send a per-request nonce CSP and sign-up and the inbox work under it", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content[- ]Security[- ]Policy/i.test(message.text())) violations.push(message.text());
  });

  const first = await page.goto("/sign-in");
  const csp = first?.headers()["content-security-policy"] ?? "";
  const directive = scriptSrc(csp);
  expect(directive).toMatch(/'nonce-[A-Za-z0-9+/]+={0,2}'/);
  expect(directive).toContain("'strict-dynamic'");
  expect(directive).not.toContain("'unsafe-inline'");
  expect(csp).toContain("frame-ancestors 'none'");

  const second = await page.request.get("/sign-in");
  expect(scriptSrc(second.headers()["content-security-policy"] ?? "")).not.toBe(directive);

  // signUp needs the hydrated form, so this proves Next's scripts ran with the nonce.
  await signUp(page);
  await expect(page.getByRole("link", { name: "Connect a mailbox" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Connect a mailbox" })).toBeVisible();
  expect(violations).toEqual([]);
});

test("API responses carry a CSP that allows nothing", async ({ request }) => {
  const response = await request.get("/api/auth/get-session");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
});
```

Run the whole suite (the CSP touches every page):
`pnpm --filter @replywise/web e2e --workers=1 --reporter=line`
Expected: PASS, including `security.spec.ts` and `auth.spec.ts` ("responses carry security headers…" still finds `frame-ancestors 'none'`).

- [ ] **Step 7: Commit**

```bash
pnpm format && pnpm lint
git add apps/web/src/lib/security-headers.ts apps/web/src/lib/security-headers.test.ts apps/web/src/proxy.ts apps/web/src/proxy.test.ts apps/web/next.config.ts apps/web/src/app/layout.tsx apps/web/e2e/security.spec.ts
git commit -m "feat(web): per-request nonce CSP with strict-dynamic and no unsafe-inline scripts" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Client IP from one trusted header

**Files:**
- Modify: `packages/config/src/env.ts`
- Test: `packages/config/src/env.test.ts`
- Modify: `apps/web/src/lib/request-context.ts`, `apps/web/src/lib/mailbox.ts`, `apps/web/src/lib/auth.ts`
- Test: `apps/web/src/lib/mailbox-context.test.ts`
- Modify: `apps/web/e2e/helpers.ts`, `apps/web/playwright.config.ts`, `.env.example`

**Interfaces:**
- Produces:
  - `WebEnv.CLIENT_IP_HEADER?: string` (lowercase header name, optional).
  - In `apps/web/src/lib/request-context.ts`: `clientIp(headers: Headers, clientIpHeader: string | undefined): string | null`, `requestContext(headers: Headers, clientIpHeader: string | undefined): RequestContext`, `betterAuthIpHeaders(clientIpHeader: string | undefined): string[]`.
  - `@/lib/mailbox` keeps `requestContext(headers: Headers): RequestContext` (now reads `CLIENT_IP_HEADER` from the env), so its callers do not change.
  - Better Auth: `advanced.ipAddress.ipAddressHeaders` = `[CLIENT_IP_HEADER]` or `[]`. Verified in `better-auth` 1.7.25 (`@better-auth/core/dist/utils/ip.mjs`): `getIP` walks `ipAddressHeaders || ["x-forwarded-for"]`, so `[]` reads no header; it then falls back to `127.0.0.1` in development/test and to a shared `no-trusted-ip` key in production (Better Auth's default behaviour, spec §3.2).
  - e2e: the web server runs with `CLIENT_IP_HEADER=x-e2e-client-ip`; `assignUniqueClientIp` sends that header.

- [ ] **Step 1: Write the failing env tests**

Append to `packages/config/src/env.test.ts`:
```ts
describe("CLIENT_IP_HEADER", () => {
  const web = {
    ...base,
    APP_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "x".repeat(32),
  };
  it("is optional and accepts a lowercase header name", () => {
    expect(parseEnv(webEnvSchema, web).CLIENT_IP_HEADER).toBeUndefined();
    expect(parseEnv(webEnvSchema, { ...web, CLIENT_IP_HEADER: "x-real-ip" }).CLIENT_IP_HEADER).toBe(
      "x-real-ip",
    );
  });
  it("rejects anything else", () => {
    for (const value of ["X-Real-IP", "x real ip", "x-real-ip:"]) {
      expect(() => parseEnv(webEnvSchema, { ...web, CLIENT_IP_HEADER: value })).toThrow(
        EnvValidationError,
      );
    }
  });
});
```

Run: `pnpm --filter @replywise/config test`
Expected: FAIL — `X-Real-IP` is accepted (unknown keys pass through) and `CLIENT_IP_HEADER` is not typed.

- [ ] **Step 2: Add the variable**

In `packages/config/src/env.ts`, add to `webEnvSchema` after `GOOGLE_CLIENT_SECRET`:
```ts
  /**
   * Lowercase name of the one header the hosting proxy always overwrites with the client IP
   * (spec M7a §3.2), e.g. x-real-ip. Unset (local dev): no IP is read from request headers.
   */
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[a-z0-9-]+$/, "expected a lowercase header name")
    .optional(),
```

Run: `pnpm --filter @replywise/config test`
Expected: PASS.

- [ ] **Step 3: Write the failing request-context tests**

Replace `apps/web/src/lib/mailbox-context.test.ts` with:
```ts
import { describe, expect, it } from "vitest";
import { betterAuthIpHeaders, clientIp, requestContext } from "./request-context";

describe("clientIp", () => {
  it("reads only the configured header and never x-forwarded-for", () => {
    const h = new Headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": " 1.2.3.4 " });
    expect(clientIp(h, "x-real-ip")).toBe("1.2.3.4");
    expect(clientIp(h, undefined)).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6" }), "x-real-ip")).toBeNull();
  });

  it("refuses a list of addresses (a proxy that appended instead of overwriting)", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.2.3.4, 5.6.7.8" }), "x-real-ip")).toBeNull();
  });

  it("caps the value at 64 characters", () => {
    expect(clientIp(new Headers({ "x-real-ip": "a".repeat(500) }), "x-real-ip")).toHaveLength(64);
  });
});

describe("requestContext", () => {
  it("combines the trusted IP and a capped user agent", () => {
    const h = new Headers({ "x-real-ip": "1.2.3.4", "user-agent": "u".repeat(400) });
    const context = requestContext(h, "x-real-ip");
    expect(context.ip).toBe("1.2.3.4");
    expect(context.userAgent).toHaveLength(300);
    expect(requestContext(h, undefined).ip).toBeNull();
  });
});

describe("betterAuthIpHeaders", () => {
  it("passes only the configured header, and none at all when unset", () => {
    expect(betterAuthIpHeaders("x-real-ip")).toEqual(["x-real-ip"]);
    expect(betterAuthIpHeaders(undefined)).toEqual([]);
  });
});
```

Run: `pnpm --filter @replywise/web test mailbox-context`
Expected: FAIL — `clientIp` and `betterAuthIpHeaders` are not exported.

- [ ] **Step 4: Implement**

Replace `apps/web/src/lib/request-context.ts` with:
```ts
import type { RequestContext } from "@replywise/mailbox";

const MAX_IP_LENGTH = 64;

/**
 * Client IP from the one header the hosting proxy overwrites (CLIENT_IP_HEADER, spec M7a §3.2).
 * Without it nothing is read: x-forwarded-for is set by clients and never trusted on its own.
 * A comma-separated value means the proxy appended rather than overwrote, so it is refused.
 */
export function clientIp(headers: Headers, clientIpHeader: string | undefined): string | null {
  if (!clientIpHeader) return null;
  const value = headers.get(clientIpHeader)?.trim();
  if (!value || value.includes(",")) return null;
  return value.slice(0, MAX_IP_LENGTH);
}

/** Audit context from request headers. */
export function requestContext(
  headers: Headers,
  clientIpHeader: string | undefined,
): RequestContext {
  return {
    ip: clientIp(headers, clientIpHeader),
    userAgent: headers.get("user-agent")?.slice(0, 300) ?? null,
  };
}

/**
 * Better Auth's `advanced.ipAddress.ipAddressHeaders`: only the trusted header. An empty list
 * makes Better Auth read no header at all (its default would be x-forwarded-for).
 */
export function betterAuthIpHeaders(clientIpHeader: string | undefined): string[] {
  return clientIpHeader ? [clientIpHeader] : [];
}
```

In `apps/web/src/lib/mailbox.ts`:
- change `import type { MailboxDeps } from "@replywise/mailbox";` to `import type { MailboxDeps, RequestContext } from "@replywise/mailbox";`
- add `import { requestContext as buildRequestContext } from "./request-context";` after the `./env` import
- replace `export { requestContext } from "./request-context";` with:
```ts
/** Audit context of this request; the IP comes only from CLIENT_IP_HEADER. */
export function requestContext(headers: Headers): RequestContext {
  return buildRequestContext(headers, getEnv().CLIENT_IP_HEADER);
}
```

In `apps/web/src/lib/auth.ts`:
- add `import { betterAuthIpHeaders } from "./request-context";` after the `./env` import
- replace `advanced: { useSecureCookies: env.NODE_ENV === "production" },` with:
```ts
    advanced: {
      useSecureCookies: env.NODE_ENV === "production",
      // Rate limiting keys on the proxy-set header only, never on x-forwarded-for (spec M7a §3.2).
      ipAddress: { ipAddressHeaders: betterAuthIpHeaders(env.CLIENT_IP_HEADER) },
    },
```

- [ ] **Step 5: Point e2e at the trusted header**

In `apps/web/e2e/helpers.ts` replace `assignUniqueClientIp` and its comment with:
```ts
/**
 * Better Auth rate-limits sign-ups per client IP (about 3 per 10s). The e2e server trusts
 * CLIENT_IP_HEADER=x-e2e-client-ip (playwright.config.ts), so each test context sends its own
 * address there instead of weakening the limiter. x-forwarded-for is ignored by the app.
 */
export async function assignUniqueClientIp(page: Page) {
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page
    .context()
    .setExtraHTTPHeaders({ "x-e2e-client-ip": `10.${octet()}.${octet()}.${octet()}` });
}
```

In `apps/web/playwright.config.ts`, add to `webServer.env` after the `...process.env` spread:
```ts
      // The e2e client sends its address in this header (helpers.ts assignUniqueClientIp).
      CLIENT_IP_HEADER: "x-e2e-client-ip",
```

Append to `.env.example`:
```bash
# Lowercase name of the header your hosting proxy always overwrites with the client IP
# (e.g. x-real-ip). Leave empty for local development: no IP is then read from headers.
CLIENT_IP_HEADER=
```

- [ ] **Step 6: Run the tests**

Run: `pnpm --filter @replywise/web test && pnpm typecheck`
Expected: PASS.
Run: `pnpm --filter @replywise/web e2e auth.spec.ts mailboxes.spec.ts --workers=1 --reporter=line`
Expected: PASS (sign-ups are not rate-limited across tests).

- [ ] **Step 7: Commit**

```bash
pnpm format && pnpm lint
git add packages/config/src/env.ts packages/config/src/env.test.ts apps/web/src/lib/request-context.ts apps/web/src/lib/mailbox.ts apps/web/src/lib/auth.ts apps/web/src/lib/mailbox-context.test.ts apps/web/e2e/helpers.ts apps/web/playwright.config.ts .env.example
git commit -m "feat(web): read the client IP only from CLIENT_IP_HEADER for Better Auth and audit logs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: OAuth callback — revoke, consume, conflict — and the web logger

**Files:**
- Modify: `packages/mailbox/src/errors.ts`, `packages/mailbox/src/connect.ts`, `packages/mailbox/src/testing.ts`
- Test: `packages/mailbox/src/connect.int.test.ts`
- Modify: `packages/db/src/queries/mailboxes.ts`
- Test: `packages/db/src/queries/mailboxes.int.test.ts`
- Modify: `apps/web/package.json`, `pnpm-lock.yaml` (workspace link only)
- Create: `apps/web/src/lib/logger.ts`, `apps/web/src/lib/log-fields.ts`, `apps/web/src/lib/log-fields.test.ts`
- Modify: `apps/web/src/app/api/oauth/[provider]/callback/route.ts`, `apps/web/src/lib/mailbox-messages.ts`
- Test: `apps/web/src/lib/mailbox-messages.test.ts`, `apps/web/e2e/mailboxes.spec.ts`

**Interfaces:**
- Produces:
  - `ConnectFailure` gains `"already_connected"`; `ConnectError` gains `revokeError: string | null` (error class of a failed best-effort revoke, for logging; default `null`).
  - `abandonConnect(deps: Pick<MailboxDeps, "db">, input: { userId: string; state: string }): Promise<void>` in `@replywise/mailbox`.
  - `deleteOAuthState(db: DbExecutor, stateHash: string, userId: string): Promise<boolean>` in `@replywise/db`.
  - `FakeProviderOptions` gains `profileError?: boolean`, `revokeError?: boolean`, `beforeProfile?: () => Promise<void>`.
  - `getLogger(): Logger` (`apps/web/src/lib/logger.ts`, server-only) and `errorFields(error: unknown): { name: string; code?: string }` (`apps/web/src/lib/log-fields.ts`, pure).
- Behaviour (spec §3.3): profile failure or a non-conflict store failure after the code exchange revokes the fresh grant (best effort); a unique-index conflict (`23505`) answers `already_connected` and does **not** revoke (Google revocation is per user+client, so it would also revoke the winning flow's tokens); a provider `error=` parameter consumes the OAuth state at once; revoke failures are logged with the error class only.

- [ ] **Step 1: Web logger (tests first)**

Create `apps/web/src/lib/log-fields.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { errorFields } from "./log-fields";

describe("errorFields", () => {
  it("keeps the class name and SQLSTATE, never the message", () => {
    const error = new Error("insert into x values ('ada@example.com', 'ya29.token')", {
      cause: { code: "23505" },
    });
    error.name = "DrizzleQueryError";
    expect(errorFields(error)).toEqual({ name: "DrizzleQueryError", code: "23505" });
    expect(errorFields(new Error("secret"))).toEqual({ name: "Error" });
    expect(errorFields("secret text")).toEqual({ name: "string" });
  });
});
```

Run: `pnpm --filter @replywise/web test log-fields`
Expected: FAIL — cannot resolve `./log-fields`.

Create `apps/web/src/lib/log-fields.ts`:
```ts
/**
 * The only error fields web code may log (spec M7a §4): the class name and, for database errors,
 * the SQLSTATE from `cause.code`. Never `message` or `stack`, which can echo query parameters,
 * addresses, bodies or tokens.
 */
export function errorFields(error: unknown): { name: string; code?: string } {
  const name = error instanceof Error ? error.name : typeof error;
  const cause =
    error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? { name, code: cause.code } : { name };
}
```

Create `apps/web/src/lib/logger.ts`:
```ts
import "server-only";
import { createLogger, type Logger } from "@replywise/observability";

const LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace"]);
const globalForLogger = globalThis as unknown as { replywiseLogger?: Logger };

/**
 * One pino logger per process, with the worker's redaction rules (spec M7a §4). Pass ids, fixed
 * codes and errorFields(error) only: never bodies, recipients, tokens or search text.
 */
export function getLogger(): Logger {
  const level = process.env.LOG_LEVEL;
  globalForLogger.replywiseLogger ??= createLogger({
    name: "web",
    level: level && LEVELS.has(level) ? level : "info",
  });
  return globalForLogger.replywiseLogger;
}
```

In `apps/web/package.json` add to `dependencies` (alphabetical positions):
```json
    "@replywise/observability": "workspace:*",
```
and
```json
    "pino": "^10.4.0",
```
(`pino` is listed so Next can resolve it as a server external package from `apps/web`, exactly as `apps/worker/package.json` lists it; the lockfile already resolves `pino@10.x`.)

Run: `pnpm install`
Expected: only the `apps/web` importer changes in `pnpm-lock.yaml`; no new packages are downloaded or added.
Run: `pnpm --filter @replywise/web test log-fields`
Expected: PASS.

- [ ] **Step 2: Write the failing DB test for `deleteOAuthState`**

In `packages/db/src/queries/mailboxes.int.test.ts` add `deleteOAuthState,` to the `./mailboxes` import list and append inside `describe("OAuth states", …)`:
```ts
  it("deletes an abandoned state only for its own user", async () => {
    const alice = await insertUser(db);
    const bob = await insertUser(db);
    await insertOAuthState(db, {
      stateHash: "h-abandoned",
      userId: alice.id,
      provider: "gmail",
      codeVerifierCiphertext: Buffer.from("v"),
      returnTo: "/settings/mailboxes",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await deleteOAuthState(db, "h-abandoned", bob.id)).toBe(false);
    expect(await deleteOAuthState(db, "h-abandoned", alice.id)).toBe(true);
    expect(await db.select().from(mailOAuthStates)).toEqual([]);
  });
```

Run: `pnpm --filter @replywise/db test:int src/queries/mailboxes.int.test.ts`
Expected: FAIL — `deleteOAuthState` is not exported.

Append to `packages/db/src/queries/mailboxes.ts` (after `consumeOAuthState`):
```ts
/** Deletes one user's OAuth state when the provider ended the flow with an error. */
export async function deleteOAuthState(
  db: DbExecutor,
  stateHash: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .delete(mailOAuthStates)
    .where(and(eq(mailOAuthStates.stateHash, stateHash), eq(mailOAuthStates.userId, userId)))
    .returning({ stateHash: mailOAuthStates.stateHash });
  return rows.length > 0;
}
```

Run: `pnpm --filter @replywise/db test:int src/queries/mailboxes.int.test.ts`
Expected: PASS.

- [ ] **Step 3: Extend the fake provider**

In `packages/mailbox/src/testing.ts`:
- change the `@replywise/mail` import to include `ProviderHttpError`:
```ts
import {
  type AuthorizationRequest,
  type MailOAuthProvider,
  OAuthError,
  type OAuthTokens,
  ProviderHttpError,
} from "@replywise/mail";
```
- add to `FakeProviderOptions`:
```ts
  /** getProfile() fails with a 500 after a successful code exchange. */
  profileError?: boolean;
  /** revoke() throws. */
  revokeError?: boolean;
  /** Awaited at the start of getProfile(), to line up concurrent connects. */
  beforeProfile?: () => Promise<void>;
```
- replace the fake's `revoke` and `getProfile` with:
```ts
    async revoke() {
      calls.revoke += 1;
      if (options.revokeError) throw new Error("revoke failed");
    },
    async getProfile() {
      if (options.beforeProfile) await options.beforeProfile();
      if (options.profileError) throw new ProviderHttpError(500, "/profile");
      return { email: options.email ?? "person@example.com", displayName: "Person" };
    },
```

- [ ] **Step 4: Write the failing connect tests**

In `packages/mailbox/src/connect.int.test.ts`:
- change `import { eq } from "drizzle-orm";` to `import { eq, sql } from "drizzle-orm";`
- change the first `./connect` import to `import { abandonConnect, completeConnect, MAILBOXES_PATH, startConnect } from "./connect";`
- in `beforeAll`, after `({ db, close } = await setupTestDb());` add:
```ts
  // Leftover from an aborted run would make every connect fail.
  await db.execute(sql`alter table mail_accounts drop constraint if exists m7a_fail`);
```
- append:
```ts
describe("completeConnect failure paths (spec M7a §3.3)", () => {
  const input = (userId: string, state: string) => ({
    userId,
    provider: "gmail" as const,
    code: "c",
    state,
    redirectUri: REDIRECT,
  });

  it("revokes the fresh grant when the profile cannot be read", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { profileError: true });
    const d = deps(fake);
    await expect(completeConnect(d, input(user.id, await begin(d, user.id)))).rejects.toSatisfy(
      reason("provider_error"),
    );
    expect(fake.calls.revoke).toBe(1);
    expect(await db.select().from(mailAccounts)).toHaveLength(0);
  });

  it("reports a failed revoke by error class only", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { profileError: true, revokeError: true });
    const d = deps(fake);
    const error = await completeConnect(d, input(user.id, await begin(d, user.id))).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConnectError);
    expect((error as ConnectError).revokeError).toBe("Error");
  });

  it("revokes the fresh grant when the mailbox cannot be stored", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail");
    const d = deps(fake);
    const state = await begin(d, user.id);
    await db.execute(sql`alter table mail_accounts add constraint m7a_fail check (false) not valid`);
    try {
      await expect(completeConnect(d, input(user.id, state))).rejects.toSatisfy(
        reason("provider_error"),
      );
    } finally {
      await db.execute(sql`alter table mail_accounts drop constraint if exists m7a_fail`);
    }
    expect(fake.calls.revoke).toBe(1);
  });

  it("answers already_connected to the loser of two concurrent first connects, without revoking", async () => {
    const user = await insertUser(db);
    let arrived = 0;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const fake = createFakeProvider("gmail", {
      email: "me@gmail.com",
      beforeProfile: async () => {
        arrived += 1;
        if (arrived === 2) open();
        await gate;
      },
    });
    const d = deps(fake);
    const s1 = await begin(d, user.id);
    const s2 = await begin(d, user.id);
    const results = await Promise.allSettled([
      completeConnect(d, input(user.id, s1)),
      completeConnect(d, input(user.id, s2)),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(reason("already_connected")(rejected[0]?.reason)).toBe(true);
    expect(await db.select().from(mailAccounts)).toHaveLength(1);
    expect(fake.calls.revoke).toBe(0);
  });
});

describe("abandonConnect", () => {
  it("consumes the user's state at once", async () => {
    const user = await insertUser(db);
    const d = deps();
    const state = await begin(d, user.id);
    await abandonConnect(d, { userId: user.id, state });
    expect(await db.select().from(mailOAuthStates)).toEqual([]);
  });
});
```

Run: `pnpm --filter @replywise/mailbox test:int src/connect.int.test.ts`
Expected: FAIL — `abandonConnect` is not exported; no revoke happens; the conflict surfaces as a raw database error.

- [ ] **Step 5: Implement the callback hardening in `@replywise/mailbox`**

Replace `packages/mailbox/src/errors.ts`'s `ConnectFailure` and `ConnectError` with:
```ts
export type ConnectFailure =
  | "not_configured"
  | "invalid_state"
  | "expired_state"
  | "provider_mismatch"
  | "access_denied"
  | "missing_scopes"
  | "already_connected"
  | "provider_error";

export class ConnectError extends Error {
  /** Error class of a failed best-effort revoke of the fresh grant, for logging only. */
  revokeError: string | null = null;

  constructor(
    readonly reason: ConnectFailure,
    detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "ConnectError";
  }
}
```
(leave `ReauthRequiredError` and `MailAccountNotFoundError` as they are).

In `packages/mailbox/src/connect.ts`:
- change the db import to `import { consumeOAuthState, deleteOAuthState, insertAuditLog, insertOAuthState, mailAccounts } from "@replywise/db";`
- add below `providerFor`:
```ts
/** Revokes a grant this flow obtained but cannot use. Best effort: returns the error class. */
async function revokeFreshGrant(
  provider: MailOAuthProvider,
  grant: TokenGrant,
): Promise<string | null> {
  try {
    await provider.revoke(grant.tokens);
    return null;
  } catch (error) {
    return error instanceof Error ? error.name : "unknown";
  }
}

function failedAfterGrant(
  reason: ConnectFailure,
  revokeError: string | null,
  detail?: string,
): ConnectError {
  const failure = new ConnectError(reason, detail);
  failure.revokeError = revokeError;
  return failure;
}

function isUniqueViolation(error: unknown): boolean {
  const codeOf = (value: unknown) =>
    value && typeof value === "object" ? (value as { code?: unknown }).code : undefined;
  return (
    codeOf(error) === "23505" || (error instanceof Error && codeOf(error.cause) === "23505")
  );
}

/**
 * The provider ended the flow with an error (e.g. access_denied): consume the state now instead
 * of waiting for the hourly purge (spec M7a §3.3). Only the user's own state is deleted.
 */
export async function abandonConnect(
  deps: Pick<MailboxDeps, "db">,
  input: { userId: string; state: string },
): Promise<void> {
  await deleteOAuthState(deps.db, hashState(input.state), input.userId);
}
```
- change `import { ConnectError } from "./errors";` to `import { type ConnectFailure, ConnectError } from "./errors";`
- in `completeConnect`, replace
```ts
  if (missing.length > 0) {
    await provider.revoke(grant.tokens).catch(() => undefined);
    throw new ConnectError("missing_scopes", missing.join(" "));
  }

  let profile: Awaited<ReturnType<MailOAuthProvider["getProfile"]>>;
  try {
    profile = await provider.getProfile(grant.tokens.accessToken);
  } catch (error) {
    throw new ConnectError("provider_error", error instanceof Error ? error.name : undefined);
  }

  return deps.db.transaction(async (tx) => {
```
with
```ts
  if (missing.length > 0) {
    throw failedAfterGrant(
      "missing_scopes",
      await revokeFreshGrant(provider, grant),
      missing.join(" "),
    );
  }

  let profile: Awaited<ReturnType<MailOAuthProvider["getProfile"]>>;
  try {
    profile = await provider.getProfile(grant.tokens.accessToken);
  } catch (error) {
    throw failedAfterGrant(
      "provider_error",
      await revokeFreshGrant(provider, grant),
      error instanceof Error ? error.name : undefined,
    );
  }

  try {
    return await storeMailbox(deps, input, grant, profile);
  } catch (error) {
    if (isUniqueViolation(error)) {
      // A concurrent first connect of this mailbox won the insert. Google revocation is per
      // user+client, so revoking this grant would also revoke the winner's tokens: keep it.
      throw new ConnectError("already_connected");
    }
    throw failedAfterGrant(
      "provider_error",
      await revokeFreshGrant(provider, grant),
      error instanceof Error ? error.name : undefined,
    );
  }
}

/** Inserts or reconnects the mailbox row and audits it, in one transaction. */
async function storeMailbox(
  deps: MailboxDeps,
  input: CompleteConnectInput,
  grant: TokenGrant,
  profile: Awaited<ReturnType<MailOAuthProvider["getProfile"]>>,
): Promise<{ mailAccountId: string; emailAddress: string; reconnected: boolean }> {
  return deps.db.transaction(async (tx) => {
```
(the body of the transaction and its closing `});` stay exactly as they are; the old closing `}` of `completeConnect` now closes `storeMailbox`).

Run: `pnpm --filter @replywise/mailbox test:int && pnpm --filter @replywise/mail test src/no-send.test.ts`
Expected: PASS (all connect, access-token and disconnect tests; the guard is unaffected).

- [ ] **Step 6: Flash copy for `already_connected` (tests first)**

Append to `apps/web/src/lib/mailbox-messages.test.ts` inside `describe("flashFromSearchParams", …)`:
```ts
  it("tells the user a mailbox connected twice at once is ready", () => {
    expect(flashFromSearchParams({ error: "already_connected" })).toEqual({
      tone: "info",
      message: "This mailbox was already connected by another sign-in that finished first. It is ready to use.",
    });
  });
```

Run: `pnpm --filter @replywise/web test mailbox-messages`
Expected: FAIL — tone is `error` with the generic message.

In `apps/web/src/lib/mailbox-messages.ts`, at the start of `flashFromSearchParams` replace
```ts
  const error = first(params.error);
  if (error) {
```
with
```ts
  const error = first(params.error);
  if (error === "already_connected") {
    return {
      tone: "info",
      message:
        "This mailbox was already connected by another sign-in that finished first. It is ready to use.",
    };
  }
  if (error) {
```

Run: `pnpm --filter @replywise/web test mailbox-messages`
Expected: PASS.

- [ ] **Step 7: Use it in the callback route**

Replace `apps/web/src/app/api/oauth/[provider]/callback/route.ts` with:
```ts
import { isMailProviderId } from "@replywise/core";
import {
  abandonConnect,
  ConnectError,
  completeConnect,
  MAILBOXES_PATH,
} from "@replywise/mailbox";
import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
import { appUrl, getMailboxDeps, oauthCallbackUrl, requestContext } from "@/lib/mailbox";

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/oauth/[provider]/callback">,
) {
  const back = (params: Record<string, string>) =>
    NextResponse.redirect(appUrl(`${MAILBOXES_PATH}?${new URLSearchParams(params)}`));

  const session = await getSession();
  if (!session) return NextResponse.redirect(appUrl("/sign-in"));

  const { provider } = await ctx.params;
  if (!isMailProviderId(provider)) return back({ error: "not_configured" });

  const query = request.nextUrl.searchParams;
  const providerError = query.get("error");
  if (providerError) {
    // The flow is over: consume its state now, not at the hourly purge (spec M7a §3.3).
    const state = query.get("state");
    if (state) {
      await abandonConnect(getMailboxDeps(), { userId: session.user.id, state }).catch(
        (error: unknown) => {
          getLogger().warn({ provider, error: errorFields(error) }, "oauth state not consumed");
        },
      );
    }
    return back({ error: providerError === "access_denied" ? "access_denied" : "provider_error" });
  }
  const code = query.get("code");
  const state = query.get("state");
  if (!code || !state) return back({ error: "invalid_state" });

  try {
    await completeConnect(getMailboxDeps(), {
      userId: session.user.id,
      provider,
      code,
      state,
      redirectUri: oauthCallbackUrl(provider),
      context: requestContext(request.headers),
    });
    return back({ connected: provider });
  } catch (error) {
    if (error instanceof ConnectError) {
      if (error.revokeError) {
        getLogger().warn(
          { provider, reason: error.reason, revokeError: error.revokeError },
          "fresh mailbox grant not revoked",
        );
      }
      return back({ error: error.reason });
    }
    getLogger().error({ provider, error: errorFields(error) }, "mailbox connect failed");
    return back({ error: "provider_error" });
  }
}
```

- [ ] **Step 8: e2e — declining consumes the state**

Append to `apps/web/e2e/mailboxes.spec.ts`:
```ts
async function countOAuthStates(email: string): Promise<number> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL must be set for e2e");
  const { db, close } = createDb(databaseUrl, { max: 1 });
  try {
    const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.email, email) });
    if (!user) throw new Error("signed-up user not found in the database");
    const rows = await db.query.mailOAuthStates.findMany({
      where: (s, { eq }) => eq(s.userId, user.id),
    });
    return rows.length;
  } finally {
    await close();
  }
}

test("declining consent consumes the OAuth state at once", async ({ page }) => {
  const email = await signUp(page);
  let state = "";
  await page.route("https://accounts.google.com/**", async (route) => {
    state = new URL(route.request().url()).searchParams.get("state") ?? "";
    await route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Google (stub)</h1>" });
  });
  await page.goto("/settings/mailboxes");
  await page.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(page.getByRole("heading", { name: "Google (stub)" })).toBeVisible();
  expect(await countOAuthStates(email)).toBe(1);

  await page.goto(`/api/oauth/gmail/callback?error=access_denied&state=${state}`);
  await expect(page.getByRole("alert").filter({ hasText: "You declined access" })).toBeVisible();
  expect(await countOAuthStates(email)).toBe(0);
});
```

Run: `pnpm --filter @replywise/web test && pnpm typecheck && pnpm --filter @replywise/web e2e mailboxes.spec.ts --workers=1 --reporter=line`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
pnpm format && pnpm lint
git add packages/mailbox/src/errors.ts packages/mailbox/src/connect.ts packages/mailbox/src/testing.ts packages/mailbox/src/connect.int.test.ts packages/db/src/queries/mailboxes.ts packages/db/src/queries/mailboxes.int.test.ts apps/web/package.json pnpm-lock.yaml apps/web/src/lib/logger.ts apps/web/src/lib/log-fields.ts apps/web/src/lib/log-fields.test.ts "apps/web/src/app/api/oauth/[provider]/callback/route.ts" apps/web/src/lib/mailbox-messages.ts apps/web/src/lib/mailbox-messages.test.ts apps/web/e2e/mailboxes.spec.ts
git commit -m "fix(mailbox): revoke unusable grants, consume declined OAuth states and answer already_connected" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Accessible mailbox settings

**Files:**
- Modify: `apps/web/src/lib/mailbox-messages.ts`
- Test: `apps/web/src/lib/mailbox-messages.test.ts`
- Modify: `apps/web/src/components/mailboxes/connect-buttons.tsx`, `apps/web/src/components/mailboxes/mailbox-list.tsx`
- Modify: `apps/web/playwright.config.ts` (Outlook unconfigured in e2e)
- Test: `apps/web/e2e/mailboxes.spec.ts`

**Interfaces:**
- Produces (in `apps/web/src/lib/mailbox-messages.ts`):
  - `notConfiguredText(provider: MailProviderId): string`
  - `reauthExplanation(provider: MailProviderId, configured: boolean): string`

- [ ] **Step 1: Write the failing copy tests**

In `apps/web/src/lib/mailbox-messages.test.ts`, change the import to `import { flashFromSearchParams, notConfiguredText, reauthExplanation } from "./mailbox-messages";` and append:
```ts
describe("mailbox settings explanations", () => {
  it("says why a connect button is disabled", () => {
    expect(notConfiguredText("outlook")).toBe(
      "Outlook isn't set up on this server yet (its OAuth client ID and secret are missing).",
    );
  });

  it("explains a mailbox that needs reauthorisation and what to do", () => {
    expect(reauthExplanation("gmail", true)).toBe(
      "Gmail stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing. Click Reconnect and sign in again to resume.",
    );
    expect(reauthExplanation("outlook", false)).toBe(
      "Outlook stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing. Reconnecting needs Outlook to be set up on this server first.",
    );
  });
});
```

Run: `pnpm --filter @replywise/web test mailbox-messages`
Expected: FAIL — the functions are not exported.

- [ ] **Step 2: Add the copy**

Append to `apps/web/src/lib/mailbox-messages.ts`:
```ts
/** Visible reason for a disabled connect button (spec M7a §3.4). */
export function notConfiguredText(provider: MailProviderId): string {
  return `${PROVIDER_LABEL[provider]} isn't set up on this server yet (its OAuth client ID and secret are missing).`;
}

/** What happened to a needs_reauth mailbox and what to do about it (spec M7a §3.4). */
export function reauthExplanation(provider: MailProviderId, configured: boolean): string {
  const label = PROVIDER_LABEL[provider];
  const what = `${label} stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing.`;
  return configured
    ? `${what} Click Reconnect and sign in again to resume.`
    : `${what} Reconnecting needs ${label} to be set up on this server first.`;
}
```

Run: `pnpm --filter @replywise/web test mailbox-messages`
Expected: PASS.

- [ ] **Step 3: Render the explanations**

Replace `apps/web/src/components/mailboxes/connect-buttons.tsx` with:
```tsx
import { MAIL_PROVIDERS, type MailProviderId } from "@replywise/core";
import { connectMailboxAction } from "@/app/(app)/settings/mailboxes/actions";
import { Button } from "@/components/ui/button";
import { notConfiguredText, PROVIDER_LABEL } from "@/lib/mailbox-messages";

export function ConnectButtons({ configured }: { configured: MailProviderId[] }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      {MAIL_PROVIDERS.map((provider) => {
        const enabled = configured.includes(provider);
        const hintId = `connect-${provider}-hint`;
        return (
          <form key={provider} action={connectMailboxAction} className="flex flex-col gap-1">
            <input type="hidden" name="provider" value={provider} />
            <Button
              type="submit"
              variant="outline"
              disabled={!enabled}
              aria-describedby={enabled ? undefined : hintId}
              className="w-full sm:w-auto"
            >
              Connect {PROVIDER_LABEL[provider]}
            </Button>
            {enabled ? null : (
              <p id={hintId} className="max-w-xs text-xs text-muted-foreground">
                {notConfiguredText(provider)}
              </p>
            )}
          </form>
        );
      })}
    </div>
  );
}
```

In `apps/web/src/components/mailboxes/mailbox-list.tsx`:
- change the messages import to `import { PROVIDER_LABEL, reauthExplanation } from "@/lib/mailbox-messages";`
- replace
```tsx
                {account.status !== "active" && configured.includes(account.provider) ? (
                  <form action={connectMailboxAction}>
                    <input type="hidden" name="provider" value={account.provider} />
                    <input type="hidden" name="loginHint" value={account.emailAddress} />
                    <Button type="submit" size="sm">
                      Reconnect
                    </Button>
                  </form>
                ) : null}
```
with
```tsx
                {account.status !== "active" && configured.includes(account.provider) ? (
                  <form action={connectMailboxAction}>
                    <input type="hidden" name="provider" value={account.provider} />
                    <input type="hidden" name="loginHint" value={account.emailAddress} />
                    <Button
                      type="submit"
                      size="sm"
                      aria-describedby={
                        account.status === "needs_reauth" ? `reauth-${account.id}` : undefined
                      }
                    >
                      Reconnect
                    </Button>
                  </form>
                ) : null}
```
- insert directly after the `<DisconnectButton … />` line:
```tsx
                {account.status === "needs_reauth" ? (
                  <p id={`reauth-${account.id}`} className="basis-full pl-7 text-xs text-destructive">
                    {reauthExplanation(account.provider, configured.includes(account.provider))}
                  </p>
                ) : null}
```

- [ ] **Step 4: e2e — the explanations are visible**

In `apps/web/playwright.config.ts`, add to `webServer.env` after the `CLIENT_IP_HEADER` line:
```ts
      // Outlook stays unconfigured in e2e so the disabled-button explanation is tested.
      OUTLOOK_CLIENT_ID: "",
      OUTLOOK_CLIENT_SECRET: "",
```

In `apps/web/e2e/mailboxes.spec.ts`:
- in "the inbox points new users to the mailboxes page", append at the end of the test:
```ts
  await expect(page.getByRole("button", { name: "Connect Outlook" })).toBeDisabled();
  await expect(page.getByText("Outlook isn't set up on this server yet")).toBeVisible();
```
- in "a user can see a reconnect prompt and disconnect a mailbox that needs reauthorisation", after `await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();` add:
```ts
    await expect(
      page.getByText("Gmail stopped accepting Replywise's access", { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Reconnect" })).toHaveAccessibleDescription(
      /Click Reconnect and sign in again/,
    );
```

Run: `pnpm --filter @replywise/web test && pnpm typecheck && pnpm --filter @replywise/web e2e mailboxes.spec.ts --workers=1 --reporter=line`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
pnpm format && pnpm lint
git add apps/web/src/lib/mailbox-messages.ts apps/web/src/lib/mailbox-messages.test.ts apps/web/src/components/mailboxes/connect-buttons.tsx apps/web/src/components/mailboxes/mailbox-list.tsx apps/web/playwright.config.ts apps/web/e2e/mailboxes.spec.ts
git commit -m "feat(web): explain disabled connect buttons and mailboxes that need reconnecting" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Robustness and logs — bounded enqueue, MailboxNotReadyError, pino in the web app

**Files:**
- Create: `apps/web/src/lib/bounded-queue.ts`, `apps/web/src/lib/bounded-queue.test.ts`
- Modify: `apps/web/src/lib/queue.ts`, `apps/web/src/lib/draft-messages.ts`
- Test: `apps/web/src/lib/draft-messages.test.ts`
- Modify: `apps/web/src/app/(app)/thread/[id]/actions.ts`, `apps/web/src/app/(app)/thread/[id]/send-actions.ts`
- Test: `apps/web/src/app/(app)/thread/[id]/actions.test.ts`, `apps/web/src/app/(app)/thread/[id]/send-actions.test.ts`
- Modify: `packages/mailbox/src/errors.ts`, `packages/mailbox/src/access-token.ts`
- Test: `packages/mailbox/src/access-token.int.test.ts`
- Modify: `apps/worker/src/jobs/generation-errors.ts`, `apps/worker/src/jobs/save-draft.ts`
- Create: `apps/worker/src/jobs/generation-errors.test.ts`
- Modify: `packages/sync/src/errors.ts`
- Test: `packages/sync/src/errors.test.ts`
- Modify: `apps/web/src/lib/search-messages.ts`
- Test: `apps/web/src/lib/search-messages.test.ts`
- Modify: `apps/web/src/lib/nav-counts.ts`
- Test: `apps/web/src/lib/nav-counts.test.ts`
- Create: `apps/web/src/lib/no-console.test.ts`

**Interfaces:**
- Consumes: `getLogger()` and `errorFields()` (Task 7); `AiActionState` (Task 4).
- Produces:
  - `ENQUEUE_TIMEOUT_MS = 5_000`, `class QueueUnavailableError extends Error` (name `"QueueUnavailableError"`), `boundedQueue(queue: JobQueue, timeoutMs?: number): JobQueue` in `apps/web/src/lib/bounded-queue.ts`. `getQueue()` returns a bounded queue.
  - `AiActionErrorCode = "ai_rate_limited" | "queue_unavailable"`; `SendActionErrorCode` gains `"queue_unavailable"`; `GENERATION_ERRORS.queue_unavailable`.
  - On an enqueue failure: Summarize fails the summary with `queue_unavailable` and returns `{ error: "queue_unavailable" }`; Generate fails the draft with `queue_unavailable` and returns it; Save to Gmail fails the save with `queue_unavailable`; Send undoes the schedule and returns `queue_unavailable` (or `send_still_scheduled` when the undo fails too, as in M6). The failed rows render the copy; the forms only render `ai_rate_limited` (which leaves no row).
  - `class MailboxNotReadyError extends Error { mailAccountId: string; reason: "provider_not_configured" | "tokens_unreadable" }` in `@replywise/mailbox`, thrown by `getValidAccessToken`. Mapped to: worker `gmail_reauth`; sync `last_error` "Mailbox access can't be used; reconnect this mailbox"; web Gmail search `needs_reauth`.

- [ ] **Step 1: Bounded enqueue (tests first)**

Create `apps/web/src/lib/bounded-queue.test.ts`:
```ts
// @vitest-environment node
import type { JobQueue } from "@replywise/queue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boundedQueue, ENQUEUE_TIMEOUT_MS, QueueUnavailableError } from "./bounded-queue";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";

function fakeQueue(enqueue: () => Promise<void>): JobQueue {
  return {
    enqueue: vi.fn(enqueue),
    scheduleRepeating: vi.fn(),
    removeRepeating: vi.fn(),
    listRepeating: vi.fn(),
    removeJob: vi.fn(async () => undefined),
    close: vi.fn(),
  } as unknown as JobQueue;
}

afterEach(() => vi.useRealTimers());

describe("boundedQueue", () => {
  it("passes a fast enqueue through", async () => {
    const inner = fakeQueue(async () => undefined);
    await expect(
      boundedQueue(inner).enqueue("thread.summarize", { threadId: THREAD_ID }, { jobId: "j" }),
    ).resolves.toBeUndefined();
    expect(inner.enqueue).toHaveBeenCalledWith(
      "thread.summarize",
      { threadId: THREAD_ID },
      { jobId: "j" },
    );
  });

  it("gives up after 5 seconds instead of hanging the request", async () => {
    vi.useFakeTimers();
    const queue = boundedQueue(fakeQueue(() => new Promise<void>(() => undefined)));
    const pending = queue.enqueue("thread.summarize", { threadId: THREAD_ID });
    const assertion = expect(pending).rejects.toBeInstanceOf(QueueUnavailableError);
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);
    await assertion;
  });

  it("maps a Redis failure to QueueUnavailableError and swallows a late one", async () => {
    await expect(
      boundedQueue(fakeQueue(async () => Promise.reject(new Error("redis down")))).enqueue(
        "thread.summarize",
        { threadId: THREAD_ID },
      ),
    ).rejects.toBeInstanceOf(QueueUnavailableError);
  });

  it("keeps the other queue methods", async () => {
    const inner = fakeQueue(async () => undefined);
    await boundedQueue(inner).removeJob("send", "job-1");
    expect(inner.removeJob).toHaveBeenCalledWith("send", "job-1");
  });
});
```

Run: `pnpm --filter @replywise/web test bounded-queue`
Expected: FAIL — cannot resolve `./bounded-queue`.

Create `apps/web/src/lib/bounded-queue.ts`:
```ts
import type { JobQueue } from "@replywise/queue";

/** Upper bound for one web enqueue (spec M7a §4). */
export const ENQUEUE_TIMEOUT_MS = 5_000;

/** Redis did not take the job in time (or failed): the action answers queue_unavailable. */
export class QueueUnavailableError extends Error {
  constructor() {
    super("queue_unavailable");
    this.name = "QueueUnavailableError";
  }
}

/**
 * Wraps a producer queue so every enqueue settles within `timeoutMs`. Timeouts and Redis errors
 * become QueueUnavailableError; callers then undo or fail their pending row. A timed-out add can
 * still land later: the worker only acts on rows that are still pending/scheduled, so it no-ops.
 */
export function boundedQueue(queue: JobQueue, timeoutMs: number = ENQUEUE_TIMEOUT_MS): JobQueue {
  return {
    ...queue,
    async enqueue(name, payload, options) {
      const add = queue.enqueue(name, payload, options);
      // A failure that arrives after the timeout must not become an unhandled rejection.
      add.catch(() => undefined);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new QueueUnavailableError()), timeoutMs);
      });
      try {
        await Promise.race([add, timeout]);
      } catch {
        throw new QueueUnavailableError();
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
```

Replace the body of `getQueue` in `apps/web/src/lib/queue.ts` and its imports so the file reads:
```ts
import "server-only";
import { createJobQueue, createProducerConnection, type JobQueue } from "@replywise/queue";
import { boundedQueue } from "./bounded-queue";
import { getEnv } from "./env";

const globalForQueue = globalThis as unknown as { replywiseQueue?: JobQueue };

/**
 * One producer connection per process; survives dev hot reloads. Web only enqueues, and every
 * enqueue settles within ENQUEUE_TIMEOUT_MS (spec M7a §4).
 */
export function getQueue(): JobQueue {
  globalForQueue.replywiseQueue ??= boundedQueue(
    createJobQueue(createProducerConnection(getEnv().REDIS_URL)),
  );
  return globalForQueue.replywiseQueue;
}
```

Run: `pnpm --filter @replywise/web test bounded-queue`
Expected: PASS.

- [ ] **Step 2: `queue_unavailable` copy (tests first)**

In `apps/web/src/lib/draft-messages.test.ts`, add `"queue_unavailable",` to `WORKER_CODES` (it is written by the web actions into the same columns) and append:
```ts
describe("queue_unavailable", () => {
  it("has the fixed copy for rows and for the send action", () => {
    expect(generationError("queue_unavailable")).toBe(
      "Background service unavailable — try again.",
    );
    expect(sendActionError("queue_unavailable")).toBe(
      "Background service unavailable — try again. Nothing was sent.",
    );
  });
});
```

Run: `pnpm --filter @replywise/web test draft-messages`
Expected: FAIL.

In `apps/web/src/lib/draft-messages.ts`:
- add to `GENERATION_ERRORS` before `internal`:
```ts
  queue_unavailable: "Background service unavailable — try again.",
```
- add `| "queue_unavailable"` to `SendActionErrorCode` (before `| "internal"`) and to `SEND_ACTION_ERRORS` before `internal`:
```ts
  queue_unavailable: "Background service unavailable — try again. Nothing was sent.",
```
- change `export type AiActionErrorCode = "ai_rate_limited";` to:
```ts
/** queue_unavailable also fails the pending row, which renders its copy; forms show only ai_rate_limited. */
export type AiActionErrorCode = "ai_rate_limited" | "queue_unavailable";
```

Run: `pnpm --filter @replywise/web test draft-messages`
Expected: PASS.

- [ ] **Step 3: Actions leave nothing pending (tests first)**

In `apps/web/src/app/(app)/thread/[id]/actions.test.ts`:
- add after the other `vi.mock` calls:
```ts
vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
```
- replace the test "marks the summary failed with a fixed code when enqueue throws, without throwing" with:
```ts
  it("fails the summary with queue_unavailable when the enqueue fails or times out", async () => {
    enqueue.mockRejectedValue(new Error("queue_unavailable"));
    await expect(summarizeThreadAction(form({ threadId: THREAD_ID }))).resolves.toEqual({
      error: "queue_unavailable",
    });
    expect(dbMocks.failSummary).toHaveBeenCalledWith({}, THREAD_ID, "queue_unavailable");
  });
```
- replace "marks the draft failed with a fixed code when enqueue throws, without throwing" with:
```ts
  it("fails the new draft with queue_unavailable when the enqueue fails or times out", async () => {
    enqueue.mockRejectedValue(new Error("queue_unavailable"));
    await expect(generateDraftAction(form({ threadId: THREAD_ID }))).resolves.toEqual({
      error: "queue_unavailable",
    });
    expect(dbMocks.failDraft).toHaveBeenCalledWith({}, DRAFT_ID, "queue_unavailable");
  });
```
- in "fails the save with a fixed code when enqueue throws, without throwing" change `"internal"` to `"queue_unavailable"`.

In `apps/web/src/app/(app)/thread/[id]/send-actions.test.ts`:
- add the same `vi.mock("@/lib/logger", …)` block after the other mocks.
- in "hands control back when the job cannot be enqueued" change `error: "internal",` to `error: "queue_unavailable",`.

Run: `pnpm --filter @replywise/web test actions.test send-actions`
Expected: FAIL — the codes are still `internal` / the actions return `{ error: null }`.

In `apps/web/src/app/(app)/thread/[id]/actions.ts`:
- add after the `@/lib/draft-messages` import:
```ts
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
```
- in `summarizeThreadAction` replace
```ts
    } catch {
      await failSummary(getDb(), threadId, "internal");
    }
```
with
```ts
    } catch (error) {
      // Nothing may stay pending without a job (spec M7a §4); the failed row shows the copy.
      getLogger().warn({ threadId, error: errorFields(error) }, "summary not enqueued");
      await failSummary(getDb(), threadId, "queue_unavailable");
      revalidatePath(`/thread/${threadId}`);
      return { error: "queue_unavailable" };
    }
```
- in `generateDraftAction` replace
```ts
  } catch {
    await failDraft(getDb(), draftId, "internal");
  }
```
with
```ts
  } catch (error) {
    getLogger().warn({ threadId, draftId, error: errorFields(error) }, "draft not enqueued");
    await failDraft(getDb(), draftId, "queue_unavailable");
    revalidatePath(`/thread/${threadId}`);
    return { error: "queue_unavailable" };
  }
```
- in `saveDraftToGmailAction` replace
```ts
    } catch {
      await failDraftSave(getDb(), draftId, "internal");
    }
```
with
```ts
    } catch (error) {
      getLogger().warn({ threadId, draftId, error: errorFields(error) }, "draft save not enqueued");
      await failDraftSave(getDb(), draftId, "queue_unavailable");
    }
```

In `apps/web/src/app/(app)/thread/[id]/send-actions.ts`:
- add after the `@/lib/draft-messages` import:
```ts
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
```
- replace
```ts
  } catch {
    // Without a job only the stuck-send scan would start it; give the draft back instead.
    try {
      await undoSend(db, user.id, draftId, now);
    } catch {
      // The row stays scheduled and recovery may still send it: the user must reload to undo.
      return fail("send_still_scheduled");
    }
    return fail("internal");
  }
```
with
```ts
  } catch (error) {
    getLogger().warn({ draftId, error: errorFields(error) }, "send not enqueued");
    // Without a job only the stuck-send scan would start it; give the draft back instead.
    try {
      await undoSend(db, user.id, draftId, now);
    } catch {
      // The row stays scheduled and recovery may still send it: the user must reload to undo.
      return fail("send_still_scheduled");
    }
    return fail("queue_unavailable");
  }
```

Run: `pnpm --filter @replywise/web test`
Expected: PASS.

- [ ] **Step 4: `MailboxNotReadyError` (tests first)**

In `packages/mailbox/src/access-token.int.test.ts`, change `import { ReauthRequiredError } from "./errors";` to `import { MailboxNotReadyError, ReauthRequiredError } from "./errors";` and append inside `describe("getValidAccessToken", …)`:
```ts
  it("throws MailboxNotReadyError when the provider is no longer configured", async () => {
    const { at, mailAccountId } = await connected();
    const nearExpiry = { ...at(new Date(T0.getTime() + 56 * MIN)), providers: {} };
    await expect(getValidAccessToken(nearExpiry, mailAccountId)).rejects.toSatisfy(
      (e: unknown) => e instanceof MailboxNotReadyError && e.reason === "provider_not_configured",
    );
  });

  it("throws MailboxNotReadyError when the stored tokens cannot be read", async () => {
    const { at, mailAccountId } = await connected();
    await db
      .update(mailAccounts)
      .set({ tokensCiphertext: Buffer.from("not-a-ciphertext") })
      .where(eq(mailAccounts.id, mailAccountId));
    await expect(getValidAccessToken(at(T0), mailAccountId)).rejects.toSatisfy(
      (e: unknown) => e instanceof MailboxNotReadyError && e.reason === "tokens_unreadable",
    );
  });
```

Run: `pnpm --filter @replywise/mailbox test:int src/access-token.int.test.ts`
Expected: FAIL — `MailboxNotReadyError` is not exported.

Append to `packages/mailbox/src/errors.ts`:
```ts
/**
 * A mailbox without usable tokens outside the connect flow (spec M7a §4): its provider is no
 * longer configured on this server, or its stored tokens cannot be decrypted or parsed.
 */
export class MailboxNotReadyError extends Error {
  constructor(
    readonly mailAccountId: string,
    readonly reason: "provider_not_configured" | "tokens_unreadable",
  ) {
    super(`Mailbox ${mailAccountId} has no usable tokens (${reason})`);
    this.name = "MailboxNotReadyError";
  }
}
```

In `packages/mailbox/src/access-token.ts`:
- change the errors import to `import { MailAccountNotFoundError, MailboxNotReadyError, ReauthRequiredError } from "./errors";`
- add below `isFresh`:
```ts
async function readTokens(deps: MailboxDeps, mailAccountId: string, blob: Buffer) {
  try {
    return await decryptTokens(deps.encryptor, mailAccountId, blob);
  } catch {
    throw new MailboxNotReadyError(mailAccountId, "tokens_unreadable");
  }
}
```
- replace `const stored = await decryptTokens(deps.encryptor, current.id, current.tokensCiphertext);` with `const stored = await readTokens(deps, current.id, current.tokensCiphertext);`
- replace `const tokens = await decryptTokens(deps.encryptor, account.id, account.tokensCiphertext);` with `const tokens = await readTokens(deps, account.id, account.tokensCiphertext);`
- replace `if (!provider) throw new ConnectError("not_configured");` with `if (!provider) throw new MailboxNotReadyError(account.id, "provider_not_configured");`

Run: `pnpm --filter @replywise/mailbox test:int`
Expected: PASS.

- [ ] **Step 5: Map it in every caller (tests first)**

Create `apps/worker/src/jobs/generation-errors.test.ts`:
```ts
import { MailboxNotReadyError, ReauthRequiredError } from "@replywise/mailbox";
import { describe, expect, it } from "vitest";
import { errorCode } from "./generation-errors";

describe("errorCode", () => {
  it("maps a mailbox without usable tokens to gmail_reauth, like a revoked one", () => {
    expect(errorCode(new MailboxNotReadyError("m1", "tokens_unreadable"))).toBe("gmail_reauth");
    expect(errorCode(new MailboxNotReadyError("m1", "provider_not_configured"))).toBe(
      "gmail_reauth",
    );
    expect(errorCode(new ReauthRequiredError("m1"))).toBe("gmail_reauth");
  });
});
```

In `packages/sync/src/errors.test.ts` add `import { MailboxNotReadyError } from "@replywise/mailbox";` and append inside `describe("describeSyncError", …)`:
```ts
  it("tells the user to reconnect a mailbox without usable tokens", () => {
    expect(describeSyncError(new MailboxNotReadyError("m1", "tokens_unreadable"))).toBe(
      "Mailbox access can't be used; reconnect this mailbox",
    );
  });
```

In `apps/web/src/lib/search-messages.test.ts` append inside `describe("gmailSearchErrorCode", …)`:
```ts
  it("treats a mailbox without usable tokens like one that needs reconnecting", () => {
    const notReady = Object.assign(new Error("Mailbox x has no usable tokens"), {
      name: "MailboxNotReadyError",
    });
    expect(gmailSearchErrorCode(notReady)).toBe("needs_reauth");
  });
```

Run: `pnpm --filter @replywise/worker test && pnpm --filter @replywise/sync test && pnpm --filter @replywise/web test search-messages`
Expected: FAIL in all three.

In `apps/worker/src/jobs/generation-errors.ts`:
- change the mailbox import to `import { MailboxNotReadyError, ReauthRequiredError } from "@replywise/mailbox";`
- replace `if (error instanceof ReauthRequiredError) return "gmail_reauth";` with
```ts
  if (error instanceof ReauthRequiredError || error instanceof MailboxNotReadyError) {
    return "gmail_reauth";
  }
```

In `apps/worker/src/jobs/save-draft.ts`:
- add `MailboxNotReadyError,` to the `@replywise/mailbox` import list
- replace `if (error instanceof ReauthRequiredError || error instanceof MailAccountNotFoundError) {` with
```ts
    if (
      error instanceof ReauthRequiredError ||
      error instanceof MailAccountNotFoundError ||
      error instanceof MailboxNotReadyError
    ) {
```

In `packages/sync/src/errors.ts`:
- add `import { MailboxNotReadyError } from "@replywise/mailbox";`
- in `describeSyncError`, insert before the `ProviderHttpError` branch:
```ts
  if (error instanceof MailboxNotReadyError) {
    return "Mailbox access can't be used; reconnect this mailbox";
  }
```

In `apps/web/src/lib/search-messages.ts` replace `if (error.name === "ReauthRequiredError") return "needs_reauth";` with
```ts
  if (error.name === "ReauthRequiredError" || error.name === "MailboxNotReadyError") {
    return "needs_reauth";
  }
```

Run: `pnpm --filter @replywise/worker test && pnpm --filter @replywise/sync test && pnpm --filter @replywise/web test search-messages`
Expected: PASS.

- [ ] **Step 6: The last `console.error` goes (tests first)**

Create `apps/web/src/lib/no-console.test.ts`:
```ts
// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

describe("web logging (spec M7a §4)", () => {
  it("never calls console in app code; server code logs through getLogger()", () => {
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((file) =>
      /\bconsole\.(log|info|warn|error|debug)\(/.test(readFileSync(join(SRC, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
```

In `apps/web/src/lib/nav-counts.test.ts`:
- replace `const countThreadViews = vi.fn();` with:
```ts
const { countThreadViews, logError } = vi.hoisted(() => ({
  countThreadViews: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("./logger", () => ({ getLogger: () => ({ error: logError }) }));
```
- change `import { afterEach, describe, expect, it, vi } from "vitest";` to `import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";` and add `beforeEach(() => logError.mockClear());` after the `afterEach` line.
- replace the test "returns null and logs a fixed message when the query rejects" with:
```ts
  it("returns null and logs a fixed message with the error class only", async () => {
    countThreadViews.mockRejectedValueOnce(new Error("secret user-1 detail"));
    expect(await loadNavCounts()).toBeNull();
    expect(logError).toHaveBeenCalledWith({ error: { name: "Error" } }, "nav counts failed");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("secret");
  });
```
- in "rethrows Next.js control-flow errors without logging", delete the `const spy = vi.spyOn(console, "error")…` line and replace `expect(spy).not.toHaveBeenCalled();` with `expect(logError).not.toHaveBeenCalled();`.

Run: `pnpm --filter @replywise/web test no-console nav-counts`
Expected: FAIL — `src/lib/nav-counts.ts` uses `console.error`.

In `apps/web/src/lib/nav-counts.ts`:
- add after the `./db` import:
```ts
import { errorFields } from "./log-fields";
import { getLogger } from "./logger";
```
- replace
```ts
    // Fixed message plus the error class only: DB error messages can echo query parameters.
    console.error("nav counts failed", error instanceof Error ? error.name : "unknown");
```
with
```ts
    // Fixed message plus the error class only: DB error messages can echo query parameters.
    getLogger().error({ error: errorFields(error) }, "nav counts failed");
```

- [ ] **Step 7: Run everything touched**

Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm --filter @replywise/mailbox test:int && pnpm --filter @replywise/worker test:int && pnpm --filter @replywise/sync test:int`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
pnpm format && pnpm lint
git add apps/web/src/lib/bounded-queue.ts apps/web/src/lib/bounded-queue.test.ts apps/web/src/lib/queue.ts apps/web/src/lib/draft-messages.ts apps/web/src/lib/draft-messages.test.ts "apps/web/src/app/(app)/thread/[id]/actions.ts" "apps/web/src/app/(app)/thread/[id]/actions.test.ts" "apps/web/src/app/(app)/thread/[id]/send-actions.ts" "apps/web/src/app/(app)/thread/[id]/send-actions.test.ts" packages/mailbox/src/errors.ts packages/mailbox/src/access-token.ts packages/mailbox/src/access-token.int.test.ts apps/worker/src/jobs/generation-errors.ts apps/worker/src/jobs/generation-errors.test.ts apps/worker/src/jobs/save-draft.ts packages/sync/src/errors.ts packages/sync/src/errors.test.ts apps/web/src/lib/search-messages.ts apps/web/src/lib/search-messages.test.ts apps/web/src/lib/nav-counts.ts apps/web/src/lib/nav-counts.test.ts apps/web/src/lib/no-console.test.ts
git commit -m "fix: bound web enqueues to 5s, add MailboxNotReadyError and log web errors through pino" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: e2e on its own database and Redis index, plus the dev cleanup script

**Files:**
- Modify: `packages/db/src/migrate.ts`
- Create: `packages/db/src/migrate.int.test.ts`
- Create: `packages/db/src/cleanup-e2e.ts`, `packages/db/src/cleanup-e2e.int.test.ts`, `packages/db/src/bin/cleanup-e2e.ts`
- Modify: `packages/db/package.json` (`cleanup:e2e` script)
- Create: `apps/web/e2e/test-env.ts`, `apps/web/e2e/global-setup.ts`
- Modify: `apps/web/playwright.config.ts`, `apps/web/e2e/seed.ts`, `apps/web/e2e/mailboxes.spec.ts`

**Interfaces:**
- Produces:
  - `ensureDatabase(url: string): Promise<boolean>` from `@replywise/db/migrate` — creates the database named in `url` when missing (true when created). Accepts only names matching `^[a-z_][a-z0-9_]*$`. Never prints the URL.
  - `cleanupE2eUsers(db: Db, options: { apply: boolean }): Promise<E2eCleanupCounts>` with `E2eCleanupCounts = { users; mailboxes; threads; drafts; usageEvents; auditLogs }` (numbers), in `packages/db/src/cleanup-e2e.ts` (not exported from the package index).
  - `pnpm --filter @replywise/db cleanup:e2e` (dry run) / `… cleanup:e2e --apply`.
  - `e2eDatabaseUrl(): string` (DATABASE_URL with the database name replaced by `replywise_test`) and `e2eRedisUrl(): string` (REDIS_URL with database index `1`) in `apps/web/e2e/test-env.ts`.

- [ ] **Step 1: `ensureDatabase` (tests first)**

Create `packages/db/src/migrate.int.test.ts`:
```ts
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { ensureDatabase } from "./migrate";
import { TEST_DATABASE_URL } from "./testing";

const SCRATCH = "replywise_m7a_ensure";

describe("ensureDatabase", () => {
  it("creates a missing database once and leaves existing ones alone", async () => {
    const target = new URL(TEST_DATABASE_URL);
    target.pathname = `/${SCRATCH}`;
    const admin = new URL(TEST_DATABASE_URL);
    admin.pathname = "/postgres";
    const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
    try {
      await sql.unsafe(`drop database if exists "${SCRATCH}"`);
      expect(await ensureDatabase(target.toString())).toBe(true);
      expect(await ensureDatabase(target.toString())).toBe(false);
      expect(await ensureDatabase(TEST_DATABASE_URL)).toBe(false);
    } finally {
      await sql.unsafe(`drop database if exists "${SCRATCH}"`);
      await sql.end();
    }
  });

  it("refuses database names it would have to quote", async () => {
    await expect(ensureDatabase("postgres://u:p@localhost:5432/bad-name")).rejects.toThrow(
      "unsupported database name",
    );
  });
});
```

Run: `pnpm --filter @replywise/db test:int src/migrate.int.test.ts`
Expected: FAIL — `ensureDatabase` is not exported.

Replace `packages/db/src/migrate.ts` with:
```ts
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createDb } from "./client";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

export async function runMigrations(
  url: string,
  folder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const { db, close } = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await close();
  }
}

const SAFE_DATABASE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * Creates the database named in `url` when it does not exist, through the server's `postgres`
 * database. Returns true when it was created. Never prints the URL (it holds a password).
 */
export async function ensureDatabase(url: string): Promise<boolean> {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!SAFE_DATABASE_NAME.test(name)) throw new Error("ensureDatabase: unsupported database name");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql`select 1 from pg_database where datname = ${name}`;
    if (rows.length > 0) return false;
    // The name matched SAFE_DATABASE_NAME, so quoting it is enough.
    await sql.unsafe(`create database "${name}"`);
    return true;
  } finally {
    await sql.end();
  }
}
```

Run: `pnpm --filter @replywise/db test:int src/migrate.int.test.ts`
Expected: PASS.

- [ ] **Step 2: Point Playwright at the test database and Redis index 1**

Create `apps/web/e2e/test-env.ts`:
```ts
/**
 * e2e runs against its own database and Redis index (spec M7a §6), derived from the dev env so
 * no extra configuration is needed. Never print these URLs: they hold credentials.
 */
export const E2E_DATABASE_NAME = "replywise_test";
export const E2E_REDIS_DB = 1;

function required(name: "DATABASE_URL" | "REDIS_URL"): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set for e2e`);
  return value;
}

/** DATABASE_URL with its database name replaced by replywise_test (same Postgres server). */
export function e2eDatabaseUrl(): string {
  const url = new URL(required("DATABASE_URL"));
  url.pathname = `/${E2E_DATABASE_NAME}`;
  return url.toString();
}

/** REDIS_URL with database index 1, so e2e jobs never reach a dev worker on index 0. */
export function e2eRedisUrl(): string {
  const url = new URL(required("REDIS_URL"));
  url.pathname = `/${E2E_REDIS_DB}`;
  return url.toString();
}
```

Create `apps/web/e2e/global-setup.ts`:
```ts
import { ensureDatabase, runMigrations } from "@replywise/db/migrate";
import { e2eDatabaseUrl } from "./test-env";

/** Creates replywise_test when missing and applies every migration before the suite. */
export default async function globalSetup(): Promise<void> {
  const url = e2eDatabaseUrl();
  await ensureDatabase(url);
  await runMigrations(url);
}
```

Replace `apps/web/playwright.config.ts` with:
```ts
import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl, e2eRedisUrl } from "./e2e/test-env";

export default defineConfig({
  testDir: "./e2e",
  // Creates replywise_test when missing and migrates it (spec M7a §6).
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /responsive\.spec\.ts/,
    },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: {
    // Always test a production build: `next dev` compiles routes on demand, which made
    // first navigations take >5s and tests flaky. CI builds in an earlier step.
    command: process.env.CI ? "pnpm start" : "pnpm build && pnpm start",
    url: "http://localhost:3000/sign-in",
    // Never test a server someone left on :3000: it may run old code against the dev database.
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      ...(process.env as Record<string, string>),
      // e2e data never reaches the dev database or the dev worker's Redis (spec M7a §6).
      // dotenv-cli in `pnpm start` does not override variables that are already set.
      DATABASE_URL: e2eDatabaseUrl(),
      REDIS_URL: e2eRedisUrl(),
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
```

In `apps/web/e2e/seed.ts`:
- add `import { e2eDatabaseUrl } from "./test-env";` after the `./fake-gmail` import
- change the doc comment `/** Direct DB seeding for e2e. Uses the same DATABASE_URL and LOCAL_KEKS as the server. */` to `/** Direct DB seeding for e2e: the e2e database (test-env.ts) and the server's LOCAL_KEKS. */`
- replace
```ts
  const url = process.env.DATABASE_URL;
  const keks = process.env.LOCAL_KEKS;
  if (!url || !keks) throw new Error("DATABASE_URL and LOCAL_KEKS must be set for e2e seeding");
```
with
```ts
  const url = e2eDatabaseUrl();
  const keks = process.env.LOCAL_KEKS;
  if (!keks) throw new Error("LOCAL_KEKS must be set for e2e seeding");
```

In `apps/web/e2e/mailboxes.spec.ts`:
- add `import { e2eDatabaseUrl } from "./test-env";` after the `./helpers` import
- replace **both** occurrences (the needs-reauth test and `countOAuthStates`) of
```ts
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL must be set for e2e");
```
with
```ts
  const databaseUrl = e2eDatabaseUrl();
```

Check no other e2e file reads the dev database:
Run: `grep -rn "process.env.DATABASE_URL\|process.env.REDIS_URL" apps/web/e2e`
Expected: no output.

- [ ] **Step 3: The dev cleanup script (tests first)**

Create `packages/db/src/cleanup-e2e.int.test.ts`:
```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { cleanupE2eUsers } from "./cleanup-e2e";
import { auditLogs, users } from "./schema/index";
import { insertMailAccount, insertThread, insertUser, resetTestDb, setupTestDb } from "./testing";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

describe("cleanupE2eUsers", () => {
  it("only counts in a dry run, then deletes @example.com users and nothing else", async () => {
    const e2e = await insertUser(db, { email: "e2e-1764500000000-abc123@example.com" });
    await insertUser(db, { email: "E2E-2@EXAMPLE.COM" }); // matched case-insensitively
    const real = await insertUser(db, { email: "me@gmail.com" });
    const lookalike = await insertUser(db, { email: "me@example.com.br" });
    const box = await insertMailAccount(db, e2e.id);
    await insertThread(db, box.id);
    await insertThread(db, box.id);
    const realBox = await insertMailAccount(db, real.id);
    await insertThread(db, realBox.id);
    await db.insert(auditLogs).values([
      { userId: e2e.id, action: "mailbox.connected" },
      { userId: real.id, action: "mailbox.connected" },
    ]);

    const expected = {
      users: 2,
      mailboxes: 1,
      threads: 2,
      drafts: 0,
      usageEvents: 0,
      auditLogs: 1,
    };
    expect(await cleanupE2eUsers(db, { apply: false })).toEqual(expected);
    expect(await db.select().from(users)).toHaveLength(4);

    expect(await cleanupE2eUsers(db, { apply: true })).toEqual(expected);
    const left = (await db.select({ id: users.id }).from(users)).map((u) => u.id).sort();
    expect(left).toEqual([real.id, lookalike.id].sort());
    expect(await db.select().from(auditLogs)).toHaveLength(1);
  });
});
```

Run: `pnpm --filter @replywise/db test:int src/cleanup-e2e.int.test.ts`
Expected: FAIL — cannot resolve `./cleanup-e2e`.

Create `packages/db/src/cleanup-e2e.ts`:
```ts
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { aiUsageEvents, replyDrafts } from "./schema/ai";
import { auditLogs } from "./schema/audit";
import { users } from "./schema/auth";
import { mailAccounts, threads } from "./schema/mail";

/** Every e2e user is `<prefix>-<time>-<rand>@example.com` (apps/web/e2e/helpers.ts). */
export const E2E_EMAIL_PATTERN = "%@example.com";

export interface E2eCleanupCounts {
  users: number;
  mailboxes: number;
  threads: number;
  drafts: number;
  usageEvents: number;
  auditLogs: number;
}

/**
 * Counts (dry run) or deletes the users whose email ends with @example.com (spec M7a §6). FK
 * cascades remove their sessions, mailboxes, threads, insights, drafts and usage; their audit
 * rows (FK set null) are deleted explicitly. A real address never matches the suffix.
 */
export async function cleanupE2eUsers(
  db: Db,
  options: { apply: boolean },
): Promise<E2eCleanupCounts> {
  const e2eUsers = sql`(select id from ${users} where lower(email) like ${E2E_EMAIL_PATTERN})`;
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{
      users: number;
      mailboxes: number;
      threads: number;
      drafts: number;
      usage_events: number;
      audit_logs: number;
    }>(sql`
      select
        (select count(*) from ${users} where id in ${e2eUsers})::int as users,
        (select count(*) from ${mailAccounts} where user_id in ${e2eUsers})::int as mailboxes,
        (select count(*) from ${threads} t
          join ${mailAccounts} ma on ma.id = t.mail_account_id
          where ma.user_id in ${e2eUsers})::int as threads,
        (select count(*) from ${replyDrafts} where user_id in ${e2eUsers})::int as drafts,
        (select count(*) from ${aiUsageEvents} where user_id in ${e2eUsers})::int as usage_events,
        (select count(*) from ${auditLogs} where user_id in ${e2eUsers})::int as audit_logs
    `);
    const row = [...rows][0];
    const counts: E2eCleanupCounts = {
      users: Number(row?.users ?? 0),
      mailboxes: Number(row?.mailboxes ?? 0),
      threads: Number(row?.threads ?? 0),
      drafts: Number(row?.drafts ?? 0),
      usageEvents: Number(row?.usage_events ?? 0),
      auditLogs: Number(row?.audit_logs ?? 0),
    };
    if (options.apply) {
      await tx.execute(sql`delete from ${auditLogs} where user_id in ${e2eUsers}`);
      await tx.execute(sql`delete from ${users} where id in ${e2eUsers}`);
    }
    return counts;
  });
}
```

Create `packages/db/src/bin/cleanup-e2e.ts`:
```ts
import { cleanupE2eUsers } from "../cleanup-e2e";
import { createDb } from "../client";

// Dev-only maintenance (spec M7a §6). Dry run by default; --apply deletes. Never prints the URL.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const apply = process.argv.includes("--apply");
const { db, close } = createDb(url, { max: 1 });
try {
  const counts = await cleanupE2eUsers(db, { apply });
  console.log(apply ? "Deleted e2e data:" : "Dry run, nothing deleted. Would delete:");
  for (const [key, value] of Object.entries(counts)) console.log(`  ${key}: ${value}`);
  if (!apply) console.log("Run `pnpm --filter @replywise/db cleanup:e2e --apply` to delete.");
} finally {
  await close();
}
```

In `packages/db/package.json` add to `scripts` after `"migrate"`:
```json
    "cleanup:e2e": "dotenv -e ../../.env -- tsx src/bin/cleanup-e2e.ts"
```
(add the comma after the `migrate` line).

Run: `pnpm --filter @replywise/db test:int src/cleanup-e2e.int.test.ts`
Expected: PASS.

**Do not run `cleanup:e2e` against the dev database in this task** (not even the dry run); the controller does that in Task 11.

- [ ] **Step 4: Run the full e2e suite against the test database**

Make sure nothing listens on :3000 or :4010, then:
Run: `pnpm --filter @replywise/web e2e --workers=1 --reporter=line`
Expected: PASS. The global setup creates/migrates `replywise_test` if needed; no "reusing existing server" message appears.

Then confirm the run wrote nothing to the dev database (read-only count, prints no secrets):
```bash
DOCKER="/c/Program Files/Docker/Docker/resources/bin/docker.exe"
PG=$("$DOCKER" ps --filter "name=postgres" --format "{{.Names}}" | head -1)
"$DOCKER" exec "$PG" psql -U replywise -d replywise -tAc "select count(*) from users where lower(email) like '%@example.com' and created_at > now() - interval '30 minutes'"
```
Expected: `0`. (`docker exec` into the running main-checkout container; no `docker compose` command, nothing is started or stopped.)

- [ ] **Step 5: Commit**

```bash
pnpm format && pnpm lint && pnpm typecheck
git add packages/db/src/migrate.ts packages/db/src/migrate.int.test.ts packages/db/src/cleanup-e2e.ts packages/db/src/cleanup-e2e.int.test.ts packages/db/src/bin/cleanup-e2e.ts packages/db/package.json apps/web/e2e/test-env.ts apps/web/e2e/global-setup.ts apps/web/playwright.config.ts apps/web/e2e/seed.ts apps/web/e2e/mailboxes.spec.ts
git commit -m "test(e2e): run against replywise_test and Redis db 1, add the dev cleanup:e2e script" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Docs and full verification

**Files:**
- Modify: `README.md`, `docs/superpowers/notes/2026-11-16-m2-followups.md`

- [ ] **Step 1: README**

In `README.md`:
- in "Checks", replace the line `pnpm --filter @replywise/web e2e           # needs docker compose up + migrated dev DB` with
```
pnpm --filter @replywise/web e2e --workers=1   # needs docker compose up; uses replywise_test + Redis db 1
```
and add below the code block:
```markdown
`pnpm test:int` and e2e both use the `replywise_test` database: run them one after the other, never at the same time. The e2e global setup creates and migrates `replywise_test` itself, and Playwright always starts its own production server (a server already on :3000 is never reused).

Old e2e accounts in the dev database (every e2e user is `…@example.com`) can be removed with `pnpm --filter @replywise/db cleanup:e2e` (dry run: prints counts) and then `pnpm --filter @replywise/db cleanup:e2e --apply`.
```
- in "Deployment", replace `In production \`LOCAL_KEKS\` is replaced by a KMS key provider (milestone M6).` with `In production \`LOCAL_KEKS\` is replaced by a KMS key provider (milestone M7b). Set \`CLIENT_IP_HEADER\` to the header your proxy overwrites with the client IP (confirmed per host in M7b).`
- append:
````markdown
## Limits and hardening (M7a)

- **AI limits per user and hour:** 30 summaries, 30 reply drafts (clicks plus auto-draft) and 300 classifications, counted from recorded usage plus requests still running. Over the limit, Summarize and Generate say "Hourly limit for this action reached — try again later" and nothing is charged; auto-draft and the classification scan simply wait for the window to free.
- **Content Security Policy:** every page gets a fresh nonce; scripts run only with it (`'strict-dynamic'`, no `'unsafe-inline'`). Because of the nonce, every page renders per request.
- **Client IP:** only the header named by `CLIENT_IP_HEADER` is trusted (Better Auth's rate limiter and the audit log). Unset locally, so no IP is read from headers; `x-forwarded-for` is never trusted on its own.
- **Background jobs:** if Redis does not take a job within 5 seconds, the action says "Background service unavailable — try again" and nothing stays pending.
- **Logs:** the web app logs with pino like the worker: ids, fixed codes and error class names only.
````

- [ ] **Step 2: Follow-up notes**

In `docs/superpowers/notes/2026-11-16-m2-followups.md`:
- in "M6 (hardening) list", append ` — done in M7a` to the lines about Better Auth's rate limiter, the audit IP, the concurrent first connect, revoking the fresh grant, logging revoke failures, consuming the OAuth state, `getValidAccessToken`'s dedicated error, the accessibility bullet (visible text and needs_reauth explanation only; focus styles and decorative arrows remain open) and Playwright `reuseExistingServer`.
- append:
```markdown
## M7a decisions to revisit

- AI limits are counted in Postgres (`countAiRequests`): usage events of the last hour plus pending summaries/drafts younger than `PENDING_STALE_MS` (5 min). The web check runs before the pending row exists, so two simultaneous clicks can both pass at 29; acceptable for a 30/h soft limit. The scan spends at most the remaining classify budget per user per run.
- `queue_unavailable` fails the pending row with that code (the row renders the copy); the Summarize/Generate forms only render `ai_rate_limited`, which leaves no row. A timed-out enqueue may still land later; the worker ignores rows that are no longer pending.
- The send limit lives in `scheduleSend`'s UPDATE as a subquery, behind a per-user `pg_advisory_xact_lock`: without the lock, READ COMMITTED lets two tabs both pass the count.
- Only HTTP 400/401/403/404 after the send call are `send_rejected`; 408, 409 and every other non-rate-limit failure are `send_unconfirmed`.
- A losing concurrent send run deletes the Gmail draft it created (drafts.delete, best effort) when `recordSendDraftId` refuses it.
- The nonce CSP makes every page dynamic: the root layout reads `x-nonce` inside `<Suspense>` for next-themes' inline script; Next adds the nonce to its own scripts from the request's CSP header. API routes get `default-src 'none'`.
- `CLIENT_IP_HEADER` unset → Better Auth gets `ipAddressHeaders: []`: 127.0.0.1 in development, one shared `no-trusted-ip` bucket in production. Production must set the header (M7b). A comma-separated value is refused for the audit IP.
- OAuth: a unique-index conflict answers `already_connected` and does not revoke (Google revocation is per user+client and would revoke the winner's tokens). Profile or store failures do revoke; on a *reconnect* of an existing mailbox this also invalidates the stored grant, so that mailbox will ask to reconnect again.
- `MailboxNotReadyError` (provider unconfigured or tokens unreadable) maps to `gmail_reauth` in the worker, `needs_reauth` in Gmail search and a fixed `last_error` in sync.
- e2e shares `replywise_test` with `pnpm test:int` (never run both at once) and uses Redis db 1. `cleanup:e2e` deletes `…@example.com` users and their audit rows.
- Deferred to M7b/M7c as specced: category calibration, Railway, KMS, error tracking, production redirect URIs, tokens encrypted outside the row lock, privacy policy and provider verification.
```

- [ ] **Step 3: Full automated verification**

Make sure nothing listens on :3000 or :4010, then run (sequentially):
```bash
pnpm db:migrate
pnpm lint && pnpm typecheck && pnpm test && pnpm test:int
pnpm --filter @replywise/web e2e --workers=1 --reporter=line
grep -rn "console\.\(log\|error\|warn\)" apps/web/src --include=*.ts --include=*.tsx | grep -v "\.test\."
```
Expected: migrations report "migrations applied" with nothing new; every suite passes (including the five no-send guard tests, `security.spec.ts` and the new limit/OAuth/a11y e2e tests); the grep prints nothing.

- [ ] **Step 4: Commit**

```bash
git add README.md docs/superpowers/notes/2026-11-16-m2-followups.md
git commit -m "docs: document M7a limits, CSP, client IP, e2e isolation and record decisions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 5 (controller only, needs the user): dev-data cleanup**

1. Run the dry run against the dev database: `pnpm --filter @replywise/db cleanup:e2e`. It prints counts only.
2. Show the counts to the user and ask for approval. Check that `users` is plausible for the number of past e2e runs and that the user's own account is not an `@example.com` address.
3. Only after the user approves: `pnpm --filter @replywise/db cleanup:e2e --apply`, then the dry run again (expect all zeros).

- [ ] **Step 6 (user present): manual check in the browser**

The user starts `pnpm dev` in their own terminal (memory pressure). In Chrome DevTools: the document response has a `Content-Security-Policy` with a fresh `'nonce-…'` per reload; the console shows no CSP violations on sign-in, inbox, a thread and Settings → Mailboxes; the theme toggle works and dark mode does not flash on reload; Summarize and Generate still work with the user's key.

---

## Definition of done (M7a)

- Send: only 400/401/403/404 are `send_rejected`; a losing run's orphan Gmail draft is deleted; two tabs can never exceed 20 sends per hour; a Gmail search never frees another search's lock.
- AI: at most 30 summarize, 30 draft and 300 classify calls per user per rolling hour; over the limit the web shows "Hourly limit for this action reached — try again later", auto-draft is skipped silently and the scan skips only that user.
- CSP: every page carries a per-request nonce with `'strict-dynamic'` and no `'unsafe-inline'` in `script-src`; the app works under it with no violations.
- Client IP only from `CLIENT_IP_HEADER`; OAuth callback revokes unusable grants, consumes declined states, answers `already_connected` on a concurrent first connect and logs revoke failures by class; mailbox settings explain disabled buttons and reconnects.
- Every web enqueue settles within 5 s (`queue_unavailable`, nothing left pending); `MailboxNotReadyError` replaces `ConnectError("not_configured")` outside the connect flow; no `console.*` remains in web code.
- e2e runs green against `replywise_test` and Redis db 1 with `--workers=1`; `cleanup:e2e` exists, dry run by default; all automated suites pass.
