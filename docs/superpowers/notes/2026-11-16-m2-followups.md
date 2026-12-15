# M2 follow-ups (from task and final reviews)

Source: subagent-driven execution of `docs/superpowers/plans/2026-11-16-m2-mailbox-connection.md`.
The final whole-branch review verdict was "ready to merge with fixes"; the fixes landed in `200fd23`.

## Manual verification (done 2026-11-17)

- Real Gmail account connected through Settings → Mailboxes: status `active`, granted scopes exactly
  `gmail.readonly` + `gmail.compose`, `tokens_ciphertext` (549 bytes) contains no `ya29`/`1//`/`accessToken`
  plaintext, OAuth state consumed, `mailbox.connected` audited.
- Disconnect: row deleted, `mailbox.disconnected` audited with `revoked: true`, app removed from
  myaccount.google.com/permissions.
- Not yet verified with a real account: Outlook (no Microsoft credentials configured); the no-JS native form
  submission under CSP `form-action 'self'` (the hydrated path works).
- Developer pitfall seen during the test: credentials were first saved as `GOOGLE_CLIENT_ID/SECRET` (app login)
  instead of `GMAIL_CLIENT_ID/SECRET` (mailbox connection); `.env` files created before M2 lack the `GMAIL_*` lines.

## Carry into the M3 (sync) plan

- `getValidAccessToken` takes `SELECT … FOR UPDATE` even when the token is fresh. Add an unlocked fast path
  (lock and re-check only near expiry) and never call it inside an open transaction on the same mailbox row,
  or the sync job will self-deadlock. — done in M3
- A successful refresh sets `status: "active"` and clears `last_error`; only reset when the status was
  `needs_reauth`, so sync errors are not clobbered. — done in M3
- `completeConnect` should enqueue `mailbox.sync`; `disconnectMailbox` should remove the mailbox's scheduled jobs — done in M3 differently: the worker reconcile job schedules new mailboxes and removes schedules for disconnected ones
  (spec §5, deliberately out of M2 scope).
- Extend the no-send guard to `apps/worker/src` once it makes Gmail/Graph data calls. — done in M3
- Test gaps: refresh failing with a non-`invalid_grant` error leaves state unchanged; cross-user disconnect makes
  no revoke call and writes no audit row; `missing_refresh_token`; `startConnect` row has the expected
  `userId`/`provider`/`stateHash`; Outlook granted-scope contents; callback happy path against a stub token server. — done in M3
- UX: the inbox empty state still says "No mailboxes connected" after a mailbox is connected. — done in M3

## M3 decisions to revisit

- Sync schedules are created by a once-a-minute reconcile job in the worker instead of being
  enqueued by the web app on connect (keeps Redis out of the web app); first sync starts within ~1 minute.
- Email HTML keeps no inline styles (sanitize-html allow-list); layout-heavy newsletters render plainly.
- Outlook mailboxes are not synced yet (Graph delta sync is the next milestone).

## M6 (hardening) list

- Better Auth's rate limiter keys on `x-forwarded-for`, which clients can spoof: configure the trusted IP header
  and require the proxy to overwrite XFF. **Blocks any public deployment.** — done in M7a
- Audit IP is the leftmost `x-forwarded-for` (now length-capped) — trust only the proxy-provided value. — done in M7a
- Concurrent first connect of the same mailbox surfaces as `provider_error` (unique index prevents duplicates);
  catch the unique violation and treat it as a reconnect. — done in M7a
- Revoke the fresh grant when `getProfile` or the upsert fails after a successful code exchange. — done in M7a
- Log revoke failures (error class only); switch the callback's `console.error` to the pino logger. — done in M7a
- Consume the OAuth state on `error=access_denied` instead of waiting for the hourly purge. — done in M7a
- `getValidAccessToken` throws `ConnectError("not_configured")` outside the connect flow — use a dedicated error. — done in M7a
- Encrypt tokens outside the row lock once a KMS key provider is used.
- Accessibility: visible text for disabled connect buttons, explanation when a `needs_reauth` mailbox's provider
  is not configured, focus-visible styles on text links, hide decorative arrows from screen readers. — done in M7a (visible text and the needs_reauth explanation only; focus styles and decorative arrows remain open)
- Docs: production redirect URIs (`${APP_URL}/api/oauth/...`), Google testing-mode refresh tokens expire after
  7 days, Gmail scopes listed in the README; Google revocation is per user+client (two Replywise users sharing a
  Gmail account affect each other on disconnect); Outlook uses `prompt=select_account` rather than the spec's
  `prompt=consent`; add `@replywise/mailbox` to the spec §3 package table.
- Playwright `reuseExistingServer` can test a stale local server on :3000. — done in M7a
- Commit co-author trailers are inconsistent across M2 commits (Opus 5.5 vs Haiku 5.5).

## M4 decisions to revisit

- Classification is enqueued by a minutely worker scan (`maintenance.enqueueClassifications`) instead of by the sync job; it also covers keys added later and keeps Redis out of the web app. Latency: up to ~1 minute after sync.
- Category = deriveCategory(urgency, importance, needs_reply) with fixed thresholds (urgency ≥ 4 → Urgent, importance ≥ 4 → Important, needs_reply → Needs Reply, importance ≥ 2 → Informational, else Low Priority); tune with real data.
- Window: only inbox threads whose last message is within 7 days are classified (user decision 2026-11-23). Older threads stay unclassified unless new mail arrives.
- A thread whose classification fails permanently keeps its failed job id (`classify_<thread>_<message>_<keyVersionMs>`) and is not retried until a new message arrives or the key is re-saved. The scan limit (200 per minute) could be filled by such threads in very large inboxes.
- The scan limit (200) is global across all users, newest first; only backlog is delayed when it fills.
- No per-user AI enqueue rate limit yet (M6 hardening).
- isFromUser now uses Gmail's SENT label (send-as aliases) — done in M4.
- `@anthropic-ai/sdk` is pinned to 1.12.0 to respect pnpm's release-age gate; upgrade once newer releases age past it.
- Classify job ids include the AI key version (`classify_<thread>_<message>_<keyVersionMs>`), so re-saving a rejected key re-enqueues pending threads immediately; the job payload carries `messageId` and skips when a newer message exists.
- Usage is recorded before output validation (the adapter calls `create`, not `parse`), and a failed usage write never changes the classification result.
- Answered threads: when the user's message is newest, sync clears needs_reply and recomputes the category without an AI call (SQL mirror of deriveCategory, parity-tested).
- Categories on a mostly promotional mailbox came out 102 low_priority / 36 informational / 0 urgent-important-needs_reply (2026-11-24 real-key check); recalibrate deriveCategory thresholds or the prompt with person-to-person mail.
- A 401/403 invalidates only the key version the job read (`updated_at` at ms precision), so a key saved meanwhile is not rejected. Key validation is one 10 s attempt; classify calls use no SDK retries (BullMQ's backoff is the only retry layer).

## M5 decisions to revisit

- Summaries live in `thread_summaries` (not `thread_insights.summary`) so unclassified threads can be summarized.
- Replies go to the sender of the newest non-user message only (no reply-all, no Cc); the draft is threaded with In-Reply-To/References.
- The signature is appended at save time, not stored in the draft body.
- Pending UI is a 2-second `router.refresh()` poll for up to 3 minutes; no job-status API.
- Pending drafts hold a placeholder ciphertext encrypted under `aad.replyDraft("pending")` (the draft id isn't known before insert); it is never decrypted.
- Auto-draft only writes in the app; saving to Gmail is always a user click.
- The M4 race (classification resurrecting needs_reply after the user's reply) is closed by an upsert guard.
- No per-user rate limit on Summarize/Generate clicks yet (M7).
- Gmail draft creation (POST) is retried only on Gmail rate limits; any other failure (timeout, 5xx, 4xx) fails the save so a retry can never create a duplicate draft — the user clicks Save again. Updates (PUT) are retried normally.
- A save request older than 10 minutes (`SAVE_STALE_MS`) and a pending summary or draft older than 5 minutes (`PENDING_STALE_MS`) are treated as abandoned: they no longer block new requests and render as retryable.
- One in-flight summary and one in-flight generated draft per thread; repeated clicks while one is fresh are ignored (no duplicate paid calls).
- Reply recipients are validated strictly (ASCII local@domain); internationalised addresses are refused with 'There is no message from someone else to reply to.' rather than risk header injection.
- The reply MIME module is `packages/mail/src/mime/replyMime.ts` (not `reply.ts`) because the no-send guard rejects `/reply` paths.
- Deferred: a Redis outage at web cold start can still hang an enqueue until the 5-minute stale window; per-user rate limits on Summarize/Generate moved to M7, where hardening now lives.

## M6 decisions to revisit

- Sending uses Gmail drafts/send after a 10 s undo window; only a rate limit (before the call or as Gmail's answer) is retried. Any other failure of the send call is `send_unconfirmed` (5xx, timeout, network, malformed success) or `send_rejected` (4xx) and is never retried.
- A `send_attempted` marker in `reply_drafts.error` is set just before the send call and cleared only on a rate-limit answer, so a crashed or duplicate job never calls Gmail twice; such rows become `send_unconfirmed` after 10 minutes.
- Scheduled sends that never ran within 10 minutes of `send_at` (job lost and not recovered) fail as `internal` (nothing was sent; "Try again" is offered). Overdue ones (> 60 s) are re-enqueued first with the same job id.
- "Try again" is offered for every send_failed code that proves nothing was sent (send_rejected and the M5 save codes), not only send_rejected.
- The send dialog refuses to confirm while the editor has unsaved edits ("Save edits" first), so the confirmed body is always the stored one; the action re-checks it (`draft_changed`).
- Sends run on their own `send` queue (concurrency 2) so AI jobs never delay a confirmed send.
- The stuck-send scan is its own minutely job (`maintenance.recoverSends`), not part of an existing one.
- The no-send guard's `/send` pattern no longer matches module paths like `./jobs/send-draft` (needed for the spec's file name); every `…/send` endpoint is still blocked.
- "Other" = INBOX + a Promotions/Social/Updates label + no message from the user. The Other view shows INBOX threads only; archived tab mail is found by search. Classification is skipped only in the minutely scan (sync never enqueued classification since M4).
- Nav counts are total threads per view: an `aria-hidden` badge plus sr-only text (", 12 threads") in the link name; they refresh on full loads and Server Actions, not on every client navigation.
- Local search uses ILIKE + pg_trgm on subject, snippet and a generated `participants_text`; no body search, limit 50, newest first. Since migration 0004, `participants_text` holds only participant names and addresses (IMMUTABLE SQL function `participants_search_text`), so JSON keys, `null` and punctuation never match.
- The confirmed body is the sent body: `scheduleSend` only applies while `body_ciphertext` still equals the bytes the action decrypted and compared (encryption is randomised, so any re-save changes them); otherwise the action answers `draft_changed`.
- If the enqueue fails and the send cannot be undone, the action answers `send_still_scheduled` ("may still be sent — reload to undo"): either the undo throws, so recovery may still send the scheduled row, or `undoSend` returns null because the worker already claimed the send. The Redis limiter fails closed: a failed INCR throws and maps to `gmail_error`.
- Migration ordering (Postgres 55P04): Drizzle applies all pending migrations in one transaction. On a fresh database, a later migration that uses the `draft_status` values added by 0003 (`scheduled`, `sending`, `sent`, `send_failed`) in a default, in data or in a partial-index predicate would fail together with 0003. Future migrations must not use those values that way, or must be applied in a separate migrate run.
- Gmail search: one in-flight search per user plus 30 Gmail requests per minute (searches and imports share the window), Redis fixed-minute counters. A recent inbox thread imported by hand is classified like any synced thread; old imports never are.
- `E2E_FAKE_GMAIL_URL` (loopback only) points the web app's Gmail client at the e2e fake.
- Deferred: Outlook sending/search/import, reply-all, attachments, a setting for which Gmail tabs are hidden.

## M7a decisions to revisit

- AI limits are 30 summaries, 30 drafts and 300 classifications per user per rolling hour, counted in Postgres (`countAiRequests`) from `ai_usage_events` plus fresh pending summary/draft rows (younger than `PENDING_STALE_MS`, 5 min). The web check runs before the pending row exists, so two simultaneous clicks can both pass at 29; acceptable for a soft limit. Over-limit users are filtered out inside the classification scan SQL, and the scan spends at most the remaining classify budget per user per run.
- Nonce CSP: the root layout sets `instant = false` and reads `headers()` outside `<Suspense>`, so every route renders per request and there are no static shells. The proxy matcher is `/((?!api/|api$|_next/static|_next/image|favicon\.ico).*)` (so pages such as `/api-keys` are not skipped); API routes are outside it and get `default-src 'none'` from `next.config.ts` headers.
- `CLIENT_IP_HEADER` controls the client IP. When it is unset, Better Auth uses a shared rate-limit bucket in production (127.0.0.1 in development). Railway's header is to be confirmed in M7b; production must set it, and the web app logs a warning at first auth use when it is unset in production.
- OAuth: a unique-index conflict (23505 on `mail_accounts_user_provider_email_uq` only) answers `already_connected` and does not revoke (Google revocation is per user+client and would revoke the winner's tokens). Any other failed callback, including a failed reconnect, revokes the whole grant, so a reconnected mailbox's stored grant is invalidated and it will ask to reconnect again.
- Enqueues from the web app are bounded at 5 s. `queue_unavailable` fails the pending row (the row renders the copy; the Summarize/Generate forms only render `ai_rate_limited`). For sends, `send_still_scheduled` is answered when the enqueue fails and the send cannot be undone: the undo throws, or `undoSend` returns null because the worker already claimed the send. A timed-out enqueue may still land later; the worker ignores rows that are no longer pending.
- The send limit lives in `scheduleSend`'s UPDATE as a subquery, behind a per-user `pg_advisory_xact_lock`: without it, READ COMMITTED lets two tabs both pass the count.
- Only HTTP 400/401/403/404 after the send call are `send_rejected`; 408, 409 and every other non-rate-limit failure are `send_unconfirmed`. A losing concurrent send run deletes the Gmail draft it created (best effort).
- `MailboxNotReadyError` (provider unconfigured or tokens unreadable) maps to `gmail_reauth` in the worker, `needs_reauth` in Gmail search and a fixed `last_error` in sync.
- e2e uses `replywise_test` and Redis db 1. `pnpm test:int` and e2e share `replywise_test` and must never run at the same time. `cleanup:e2e` does a dry run by default; `--apply` deletes `…@example.com` users and their audit rows from the dev database.
- Deferred to M7b: KMS key provider, error tracking, Railway deployment, and encrypting tokens outside the row lock.
- Postponed: category calibration.

## M8 decisions to revisit

- Rule scores (urgency, importance, needsReply): urgent (4, 4, nr), important (2, 4, nr), needs_reply (2, 3, true), informational (1, 2, false), low (1, 1, false). Each derives its own category through `deriveCategory`, so `markThreadAnswered` works on rule rows unchanged.
- `thread_insights.source` ('rules' | 'ai', text + CHECK) and `user_preferences.prioritization` ('rules' default) arrive in migration 0005 without enum values (55P04). Rule rows have no `ai_provider`; a CHECK requires it for AI rows.
- Rules run inside `persistThreads` for every stored thread that is in INBOX, not Other, and whose newest message is inbound; under AI they keep an AI row for the same newest message. Existing users start on Rules but their old AI rows stay until the thread's next sync, a switch to Rules, or convergence (up to 200 a minute in total: one global budget across all users, not per user).
- Switching to Rules recomputes the newest 1000 candidate threads in the request (one transaction). Auto-draft remains tied to AI classification.
- Trash: `moveThreads` in `@replywise/sync`, concurrency 5, local labels updated right after Gmail answers. Untrash restores INBOX only when the thread has inbound mail, locally and in Gmail: after `threads/{id}/untrash` (which may only remove TRASH), the same rule (`hasInbound` from `listTrashTargets`, shared SQL with `setThreadsTrashed`) triggers `threads/{id}/modify` adding INBOX; a failed modify counts as a failed untrash with the same codes. If the local relabel throws after Gmail moved the threads, it is logged (ids and error class) and the threads still count as done. The 60/min limit counts deletes only (Undo is not rate-limited) and is a fixed one-minute window (clock minute, Redis key per minute), not a sliding one; a request is counted up front (one INCRBY) and refused whole when it would pass 60. Selection is capped at 50: once 50 rows are ticked, the other row boxes are disabled with the note "Up to 50 at a time" (aria-describedby). When Undo partly fails, the toast keeps Undo for the retryable failures (`gmail_error`, `rate_limited`, `needs_reauth`).
- Accepted: Undo re-adds INBOX to every restored thread with inbound mail, so a thread that was archived before it was trashed comes back to the inbox. Replywise does not remember pre-trash labels.
- The classify job re-checks, before loading the key and calling AI, that the thread is still in INBOX, not trashed and not Other (`isThreadClassifiable`, built on `notTrashedSql`/`otherThreadSql`); otherwise it skips silently.
- A thread is hidden only when it is in Trash and no longer in INBOX, so trashing a single message in Gmail keeps the conversation visible. Threads with a scheduled or in-progress send cannot be deleted.
- The thread view returns to the last list stored in sessionStorage (`rw:last-list`), default /inbox. The Undo toast lives in the `(app)` layout.
- ~~Release note (M8): existing AI users move to Rules (the new default).~~ Superseded by Task 13 below: AI is the default again.
- **Task 13 (2026-12-07, after a real test): AI classification is the default again.** Rules proved poor in real use: many marketing emails scored needs_reply or urgent, and marketing senders that send no list headers (the AliExpress mail stored after the 0006 fix still has `is_bulk = false`) defeat the bulk detection. Decisions:
  - `Prioritization` is `'ai' | 'rules' | 'off'`; the default is `'ai'`, and a missing `user_preferences` row means `'ai'` everywhere (scan, `getPrioritization`, rule upsert guard, convergence).
  - The default classification model is Claude Haiku 5.5 (`DEFAULT_AI_MODELS.classification` and the column default); generation stays on Opus 5.5. Rows that already store a model keep it, including rows created before 0007 with the old Opus default (indistinguishable from a choice).
  - Settings → AI → Priority: "AI (recommended)", "Rules (free, basic)", "Off". Off writes no insight during sync, is skipped by the scan and by convergence, makes no paid call in the classify job, leaves existing insights as they are, and has no auto-draft.
  - Migration 0007 changes both column defaults, re-creates `user_preferences_prioritization_check` with `'off'`, and moves every `'rules'` row to `'ai'` (0005 put everyone on Rules by default; nobody chose it).
  - Convergence and the rule upsert's `overwriteAi` now act only for users whose row says `'rules'`.
  - Release note: every user is on AI after 0007. Users without a valid key see the "Add key" banner; they can pick Rules or Off to make it go away.
- Deferred minor review items:
  - Rules: `.slice(0,80)` can split surrogate pairs (display only); no derive-category case for urgent via a known correspondent in Cc only; IMPORTANT/STARRED are bare literals.
  - Scan and convergence: switching to Rules mid-call can leave one AI row (self-heals through convergence; add a comment); ~~no scan test for a user without a `user_preferences` row~~ (added in Task 13); the index is built non-concurrently (fine at this size); `applyRuleInsights`/converge log candidates rather than rows written (over-reports); the converge query cost grows with AI rows (monitor); no id tie-break in ordering; O(n^2) map spread.
  - Persist: no explicit test that user-last threads are skipped, and no rollback test; a thread leaving INBOX keeps its old rule row (harmless, since trashed threads leave lists through labels).
  - Settings: a test title overclaims ("says re-sorted"); no unit test for the banner matrix or marker (covered in e2e); the marker treats any non-"rules" value as AI; "re-sorted" copy shows even when already on Rules.
  - Trash API: the 500-error test does not assert status/rateLimited; a send_in_progress race is accepted (millisecond window); non-string ids are dropped silently; the gmail_error test does not assert the log; the audit-failure path is untested; a PEXPIRE failure is ignored (inherited); gaps remain in the token-once-per-mailbox, two-mailbox mixed reauth and broken/revoked label tests; the undo test does not assert the setup trash result, and limiter-not-called is checked through incrementBy.
  - Web: no positive `canTrash` test at the sync layer; the e2e "new users" test does not check rule-sorting.
## Done in M8: bulk-mail detection for rule priority

- An AliExpress marketing email (Primary tab, local part matching no automated pattern) was scored needs_reply. Fixed with migration 0006 (`messages.is_bulk`, default false): the Gmail parser sets `isBulk` from `List-Unsubscribe`, `List-Id`, `Precedence: bulk|list|junk` or `Auto-Submitted` other than `no` (only the boolean is stored), and `prioritizeByRules` treats a bulk newest inbound message as automated, with the reason "Bulk email (has an unsubscribe link)": informational, or important when Gmail marked it IMPORTANT or starred; never needs_reply.
- **Limitation:** messages synced before 0006 keep `is_bulk = false` until they are refetched (the thread gets new mail or is re-synced), because their headers were not stored.

## M7b decisions (Railway deploy)

- Railway over Vercel: the worker is a long-running BullMQ process and needs Postgres and Redis on the same private network.
- Railway subdomain for now; custom domain later.
- KEK as a sealed `LOCAL_KEKS` variable; a KMS key provider is deferred to M7c.
- Error tracking is Railway logs only (pino JSON); no Sentry.
- Approach A: Railway builds each service from GitHub with its Dockerfile and auto-deploys from `main` with "Wait for CI" on.
- Production starts with empty data; the owner signs up and connects Gmail there.
- Both services run the migration bundle as pre-deploy, serialised by a Postgres advisory lock.
- `cleanup:e2e` refuses any non-local database host.
- `CLIENT_IP_HEADER=x-real-ip` per Railway specs page. Overwriting of the header is not contractually documented; Railway staff say it is overwritten at the edge.

## M9 decisions (2026-12-14)

- **Reading pane:**
  - always on from `lg` and driven by `?open=<id>` on list pages;
  - CSS-only single column below `lg`;
  - `/thread/<id>` kept for old links;
  - after Delete in the pane, open the next row, else the previous one, else the empty pane;
  - `#` deletes checked rows first, else the open thread.
- **Placeholders:**
  - `[…]` with 1–40 characters, no brackets or line breaks;
  - highlighted by a mirror behind the unchanged textarea;
  - Send is blocked in the UI and by `scheduleSendAction` (`placeholders_left`);
  - saving to Gmail drafts is still allowed;
  - the signature is not checked.
- **Out of scope:** turning the pane off, a resizable divider, j/k navigation, prompt changes.
