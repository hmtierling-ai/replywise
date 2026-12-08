# M8 — Trash from Replywise and rule-based priority

- **Date:** 2026-12-01
- **Status:** Approved in brainstorming, awaiting spec review
- **Parent spec:** `docs/superpowers/specs/2026-11-15-replywise-design.md`
- **Provider scope:** Gmail only for trash. Rule-based priority works for any synced mailbox.

## 1. Goals and decisions

| Topic | Decision |
|---|---|
| Delete | Move Gmail threads to Trash (recoverable for 30 days in Gmail), one thread or several at once, with an Undo that untrashes. No permanent delete. |
| Permission | Add `https://www.googleapis.com/auth/gmail.modify` to the Gmail scopes. Mailboxes connected before M8 keep working; only Trash is disabled until the user reconnects once. |
| Priority | ~~Rules by default (free, instant, deterministic). AI classification becomes an opt-in setting.~~ Revised 2026-12-07 (see §4): AI classification by default with Claude Haiku 5.5; Rules stay as a free, basic option; Off turns classification off. |
| Motivation | Cost. Measured on 2026-12-01: since M6 only ~4 classifications/week reach the AI (Haiku ≈ US$0.0002 each); the larger spend is Summarize/Generate on Opus, which stay as they are. |
| Out of scope | Archive, permanent delete, Outlook trash, user-defined rules (VIP senders, custom keywords), changing Summarize/Generate. |

## 2. Trash

### 2.1 Permission
- `packages/mail/src/gmail.ts` requests `gmail.modify` in addition to `gmail.readonly` and `gmail.compose`; the callback's granted-scope check requires it for new connections.
- A mailbox whose stored `granted_scopes` lacks `gmail.modify` stays `active` (sync, drafts, send keep working). Trash controls for its threads are disabled with the visible hint "Reconnect Gmail to allow deleting" linking to Settings → Mailboxes; reconnecting grants the scope.
- Spec §5 of the parent spec (scopes) and the privacy notes are updated to list `gmail.modify` and why.

### 2.2 Gmail client
- New functions in `@replywise/mail` (Gmail API, `POST users/me/threads/{id}/trash` and `.../untrash`): `trashThread(id)`, `untrashThread(id)`. Errors map to the existing `ProviderHttpError` (path only, never query or body). The no-send guard stays unchanged (these are not send endpoints).

### 2.3 Server Actions (web)
- `trashThreadsAction({ threadIds })` with 1–50 ids:
  - Every id must belong to the signed-in user (one query joining `mail_accounts.user_id`) and to a Gmail mailbox that has `gmail.modify`; others are reported as `not_allowed` and skipped.
  - Threads with a reply draft in `scheduled` or `sending` are refused with `send_in_progress` ("Cancel the scheduled send first").
  - Calls Gmail trash with concurrency 5 using a valid access token from `@replywise/mailbox`.
  - For each success, updates the local thread in the same request: add `TRASH`, remove `INBOX` from `provider_labels`, so it leaves every list immediately; the next sync reconciles.
  - Returns `{ trashed: string[], failed: { id, code }[] }` with fixed codes (`not_allowed`, `send_in_progress`, `needs_reauth`, `rate_limited`, `gmail_error`).
  - Audit `threads.trashed` with `{ count, mailAccountIds }` (ids only).
- `untrashThreadsAction({ threadIds })`: same ownership checks; calls untrash; restores `INBOX` and removes `TRASH` locally; audit `threads.untrashed`.
- Rate limit: at most 60 trash/untrash thread operations per user per minute (Redis counter, reusing the M6 limiter store, fail closed → `rate_limited`).

### 2.4 UI
- Thread view: a **Delete** button (Gmail mailboxes) next to the existing actions; after success it returns to the list the user came from and shows "Moved to Trash — **Undo**".
- Lists (Inbox, AI category tabs, Other, Sent, search results): a checkbox per row, "Select all on this page", and **Delete selected** (max 50). After success: "N conversations moved to Trash — **Undo**"; partial failures list counts by reason.
- Undo stays visible for 10 seconds and calls `untrashThreadsAction` with the trashed ids.
- Keyboard: `#` deletes the open or selected thread(s) (Gmail convention); it is ignored while typing in inputs.

## 3. Rule-based priority

### 3.1 Rules
A pure function in `@replywise/core`, `prioritizeByRules(input) → { urgency, importance, needsReply, reasons[] }`, where the category stays `deriveCategory(scores)` (so `markThreadAnswered` and every existing consumer keep working). Inputs come from synced data only: thread labels, the newest inbound message (from, to, cc, subject), and whether the user has ever sent mail to that sender in this mailbox (`knownCorrespondent`).

Precedence (first match wins):

| Category | Condition | Scores (urgency, importance, needsReply) |
|---|---|---|
| urgent | Subject contains an urgency term (`urgente`, `urgent`, `asap`, `hoje`, `today`, `prazo`, `deadline`; case- and accent-insensitive, whole word) **and** (user is in To **or** knownCorrespondent) | 4, 4, needsReply |
| important | Gmail `IMPORTANT` label **or** `STARRED` **or** (knownCorrespondent **and** user is in To) | 2, 4, needsReply |
| needs_reply | Newest message is inbound, user is in To, and the sender is a person (not automated) | 2, 3, true |
| informational | User only in Cc, or the sender is automated | 1, 2, false |
| low_priority | Everything else | 1, 1, false |

- `needsReply` for urgent/important is true when the needs_reply condition also holds.
- "Automated sender": local part matches `noreply`, `no-reply`, `donotreply`, `do-not-reply`, `notifications?`, `mailer-daemon`, `bounce`, `newsletter`, `alerts?` (case-insensitive).
- "User is in To": any address of the mailbox owner (the mailbox email) appears in the To list.
- Reasons are fixed, human-readable strings per matched rule, e.g. "Gmail marked it as important", "You have written to {sender name} before", "Sent directly to you", "You are only in copy", "Automated sender". Sender names are taken from synced data (already shown in the UI); no other content.

### 3.2 When rules run
- During sync, for every INBOX thread that is not "Other" and whose newest message changed, in the same transaction as the upserts. Instant and free.
- When the newest message is from the user, the existing answered-thread recompute applies unchanged.
- When the user switches the setting to Rules, all their INBOX non-Other threads are recomputed by rules in one pass (bounded batch in the request or a worker job, whichever the plan chooses).

### 3.3 Setting and AI opt-in
- New user preference `prioritization: "rules" | "ai"`, default `"rules"` for all users, including existing ones.
- Settings → AI shows **Priority: Rules (free) / AI**. With AI selected, `maintenance.enqueueClassifications` works as today (Other skipped, M7a limits apply) and AI results overwrite rule results. With Rules selected, the scan enqueues nothing.
- `thread_insights` gains `source` (`'rules' | 'ai'`, text with a CHECK constraint; migration sets existing rows to `'ai'`). The UI may show a small "AI" or "Rule" marker on the reasons.
- Summarize and Generate are unchanged.

## 4. Plan-time clarifications (2026-12-02)

- §2.3 untrash restores `INBOX` only for threads that contain inbound mail, so Sent-only threads never land in the inbox.
- §3.2 switching to Rules re-scores the user's newest 1000 INBOX non-Other threads in one transaction. Users whose preference is Rules but who still have older AI-sourced insights (all existing users, since Rules is the default) are converged by the minutely scan: each run re-scores up to 200 of their AI-sourced INBOX threads by rules.
- §3.3 `thread_insights.ai_provider` becomes nullable, with a CHECK requiring it when `source = 'ai'`.
- Auto-draft stays tied to AI classification; under Rules it does not run.

### Plan-time note (2026-12-07, Task 13)

- After a real test, the §1 Priority decision is reversed: rules scored many marketing emails needs_reply or urgent, and marketing senders without list headers defeat the bulk detection. AI classification is the default again (`DEFAULT_PRIORITIZATION = 'ai'`; a missing preferences row means AI), with Claude Haiku 5.5 as the default classification model. Rules stay as a free, basic option, and a third value, `'off'`, turns classification off (no sync-time rules, no scan, no convergence, no paid call, no auto-draft; existing insights stay). Migration 0007 moves every `'rules'` row to `'ai'`, since 0005 had put everyone on Rules by default.

## 5. Testing
- Unit: `prioritizeByRules` table tests (every rule, precedence, automated-sender patterns, accent-insensitive terms, Cc-only); Gmail trash/untrash client; action input validation and code mapping; rate-limit.
- Integration (Postgres): ownership and scope checks (user A cannot trash user B's threads; mailbox without `gmail.modify` refused); `send_in_progress` refusal; local label update; rules written during sync with `source='rules'`; switching settings recomputes; scan enqueues nothing under Rules.
- e2e (fake Gmail): delete from thread view + Undo; bulk delete in Other; disabled hint for a mailbox without `gmail.modify`; Settings toggle shows rule-based categories.
- Manual: reconnect Gmail, delete a real thread, verify it is in Gmail Trash, Undo, verify it returns.
