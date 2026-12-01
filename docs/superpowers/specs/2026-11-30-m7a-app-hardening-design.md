# M7a — App hardening (personal use first)

- **Date:** 2026-11-30
- **Status:** Approved in brainstorming, awaiting spec review
- **Parent spec:** `docs/superpowers/specs/2026-11-15-replywise-design.md` (§10 roadmap: M7 is split into M7a app hardening, M7b production on Railway, M7c public launch)
- **Context:** the user runs Replywise for personal use first and plans to host it on Railway afterwards (M7b). M7a needs no external accounts or services.

## 1. Goals and decisions

| Topic | Decision |
|---|---|
| Order | Small M6 follow-ups first (§5), then AI limits, web/OAuth security, robustness and logs, then test isolation. |
| AI limits | Counted in Postgres from `ai_usage_events` plus in-flight work, per user and task, rolling 1 hour. Not Redis. |
| Client IP | One configurable header (`CLIENT_IP_HEADER`) that the hosting proxy always overwrites; unset in local dev. `x-forwarded-for` is never trusted on its own. |
| CSP | Per-request nonce with `strict-dynamic`; no `unsafe-inline` in `script-src`. |
| Category calibration | Postponed: only one primary-inbox thread is classified today (promotions moved to "Other" in M6). Revisit after some days of real classified mail. |
| Test data | e2e runs against a separate database and Redis index; the dev database is cleaned once, after the user approves a dry run. |
| Out of scope (M7b) | Railway deployment, KMS key provider, error tracking service, production redirect URIs, encrypting tokens outside the row lock. |
| Out of scope (M7c) | Privacy policy, Google verification/CASA, Microsoft publisher verification. |

## 2. Per-user AI limits

- Limits live as constants in `@replywise/core`:

  | Task | Limit per user per rolling hour |
  |---|---|
  | `summarize` (user clicks) | 30 |
  | `draft` (user clicks and auto-draft) | 30 |
  | `classify` (automatic scan) | 300 |

- One query in `@replywise/db` returns, for a user and task, the number of `ai_usage_events` rows in the last hour plus in-flight requests (pending summaries for `summarize`, pending reply drafts for `draft`; none for `classify`). The web actions and the worker use the same query.
- **Web:** the Summarize and Generate actions check the limit before creating the pending row or enqueueing. Over the limit, they return the fixed code `ai_rate_limited` and the UI shows "Hourly limit for this action reached — try again later". Nothing is charged or enqueued.
- **Auto-draft:** when the user is over the `draft` limit, the auto-draft step is skipped silently (no error row).
- **Classification scan:** `maintenance.enqueueClassifications` skips threads of users at or over the `classify` limit; their threads stay unclassified and are picked up once the window frees. Other users are unaffected.
- No dollar-based cap in this milestone (the table already stores tokens and model, so one can be added later).

## 3. Web and OAuth security

### 3.1 Nonce-based CSP
- `apps/web/src/proxy.ts` generates a random nonce per request and sets the CSP header with `script-src 'self' 'nonce-<n>' 'strict-dynamic'` (no `'unsafe-inline'` for scripts). Next.js reads the nonce from the request header so its own scripts carry it.
- The other directives in `lib/security-headers.ts` stay as they are (frame-ancestors none, etc.). Pages that need a nonce render dynamically, which matches the existing Suspense/`connection()` setup.
- Tests: unit test of the header builder; an e2e check that the CSP header contains a nonce and no `'unsafe-inline'` in `script-src`, and that sign-in and the inbox still work.

### 3.2 Client IP
- New optional env `CLIENT_IP_HEADER` (lowercase header name, e.g. `x-real-ip`).
- Better Auth's rate limiter and the audit context read the client IP only from that header. When it is unset, no IP is taken from headers (Better Auth falls back to its default behaviour; audit `ip` is null).
- The leftmost-`x-forwarded-for` reading in `lib/request-context.ts` is removed.
- Which header Railway guarantees is confirmed in M7b and set there.

### 3.3 OAuth callback
- If fetching the profile or upserting the mailbox fails after a successful code exchange, the fresh grant is revoked at the provider (best effort) before returning the error.
- `error=access_denied` (and any provider error parameter) consumes the OAuth state immediately instead of waiting for the hourly purge.
- A concurrent first connect of the same mailbox (unique-index conflict) returns "already connected" instead of `provider_error`.
- Revoke failures are logged with the error class only.
- Exception (plan-time clarification, 2026-11-30): on a unique-index conflict (a concurrent connect of the same mailbox won), the grant is NOT revoked, because Google revokes per user and client and that would invalidate the winning connection's tokens. A failed *reconnect* does revoke, which also invalidates the existing mailbox's grant; the user reconnects once.

### 3.4 Accessibility of the mailbox settings
- Disabled connect buttons show visible text explaining why (e.g. provider not configured).
- A `needs_reauth` mailbox explains what happened and what to do (reconnect).

## 4. Robustness and logs

- **Bounded enqueue:** every web enqueue (summarize, generate, save to Gmail, send) is bounded to 5 seconds. On timeout the action returns the fixed code `queue_unavailable` ("Background service unavailable — try again") and undoes or never creates the pending state, so nothing is left pending without a job. Send keeps its M6 behaviour (`undoSend`, `send_still_scheduled`).
- **Access-token error:** `getValidAccessToken` throws a dedicated `MailboxNotReadyError` (instead of reusing `ConnectError("not_configured")`) when a mailbox has no usable tokens outside the connect flow; callers map it to their existing fixed codes.
- **Web logging:** server-side web code logs through the pino logger from `@replywise/observability` with the same redaction rules as the worker. The remaining `console.error` calls in web server code are replaced. Logs never contain bodies, recipients, tokens or search text.

## 5. M6 follow-ups

- **Send rejection codes:** after a send attempt, only HTTP 400, 401, 403 and 404 map to `send_rejected` (resendable). Any other 4xx (e.g. 408, 409) maps to `send_unconfirmed`.
- **Orphan duplicate draft:** when a losing concurrent send run created a new Gmail draft that it cannot record (`recordSendDraftId` refused), it deletes that draft (best effort) so no second copy of the reply sits in Gmail Drafts. Draft deletion uses the Gmail drafts delete endpoint, which is not a send endpoint; the no-send guard stays unchanged.
- **Atomic send rate limit:** the 20-per-hour check moves into the `scheduleSend` UPDATE (a subquery condition), so concurrent confirms from two tabs cannot exceed the limit. A refused update because of the limit still returns `send_rate_limited`.
- **Search lock owner:** the Gmail-search in-flight lock stores a random token and is released with a compare-and-delete (Lua script), so a slow search can never release another search's lock.

## 6. Test isolation and dev-data cleanup

- **Separate e2e database:** Playwright's web server and seed use `replywise_test` (same Postgres container) and Redis database index 1. The Playwright web server command first runs `pnpm --filter @replywise/db e2e:prepare` (creates the database if missing and runs the migrations) and flushes Redis db 1, because Playwright starts the web server before any global setup. `reuseExistingServer` is turned off so a stale server on :3000 is never tested.
- **Dev cleanup script:** `pnpm --filter @replywise/db cleanup:e2e` deletes users whose email ends with `@example.com` (all e2e users; cascades remove their mailboxes, threads, insights, drafts and usage). It defaults to a dry run that prints counts; deletion needs `--apply`. The user's real account is never matched. The controller runs the dry run and applies it only after the user approves the counts.

## 7. Testing

- Unit and integration tests for every item above, including: AI-limit window and per-user isolation, scan skipping limited users, `ai_rate_limited` in both actions, bounded enqueue timeout, CSP header builder, client-IP selection, OAuth callback revoke/consume/conflict paths, send code mapping, orphan-draft deletion, atomic send limit under two concurrent schedules, lock compare-and-delete.
- e2e: full suite green against `replywise_test` with `--workers=1`, plus the CSP check.
- No new dependencies.
