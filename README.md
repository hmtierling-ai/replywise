# Replywise

AI email assistant: classifies, summarizes and drafts replies into your Gmail/Outlook drafts. Never sends email without your confirmation.

Design: `docs/superpowers/specs/2026-11-15-replywise-design.md`

## Local development

Requirements: Node 22+ (24 recommended, see `.nvmrc`), pnpm 11, Docker.

```bash
pnpm install
cp .env.example .env   # then fill LOCAL_KEKS and BETTER_AUTH_SECRET (commands in the file)
docker compose up -d --wait
pnpm db:migrate
pnpm dev               # web on http://localhost:3000 + worker
```

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test   # no infrastructure needed
pnpm test:int                              # needs docker compose up
pnpm --filter @replywise/web e2e --workers=1   # needs docker compose up; uses replywise_test + Redis db 1
```

`pnpm test:int` and e2e both use the `replywise_test` database: run them one after the other, never at the same time. Before the server starts, Playwright's webServer command runs `pnpm --filter @replywise/db e2e:prepare` (creates `replywise_test` when missing and migrates it) and then flushes Redis database 1 (and only 1: no worker runs during e2e, so its jobs would otherwise pile up). Playwright always starts its own production server: a server already on :3000 is never reused.

Locally, the webServer command builds the app first (`pnpm build`, about 15 minutes on an 8 GB machine; the server start timeout is 20 minutes). To re-run e2e without rebuilding, build once yourself and set `E2E_SKIP_BUILD=1`:

```bash
pnpm --filter @replywise/web build
E2E_SKIP_BUILD=1 pnpm --filter @replywise/web e2e --workers=1   # starts the existing build
```

Rebuild after every code change: with `E2E_SKIP_BUILD=1` the tests run against whatever build is on disk.

Old e2e accounts in the dev database (every e2e user is `…@example.com`) can be listed with `pnpm --filter @replywise/db cleanup:e2e` (dry run: prints counts, deletes nothing). `pnpm --filter @replywise/db cleanup:e2e --apply` **deletes data from the dev database** (those users and their audit rows): check the dry-run counts first.

## Deployment

Two images, one Postgres (≥16), one Redis:

| Image | Build | Run |
|---|---|---|
| web | `docker build -f apps/web/Dockerfile .` | `node apps/web/server.js` (port 3000) |
| worker | `docker build -f apps/worker/Dockerfile .` | `node apps/worker/dist/index.js` |

Production runs on Railway: see [docs/deploy/railway.md](docs/deploy/railway.md). Each image runs
`node /app/db/dist/migrate.mjs` as its pre-deploy step (migrations are serialised by an advisory
lock). Migrations must be expand-only: old code briefly runs against the new schema and a rollback
does not revert them. Required env: see `.env.example`; on Railway set `CLIENT_IP_HEADER=x-real-ip`, and `ALLOW_SIGNUP=false` once you have signed up.

## Connecting mailboxes in development

Replywise never asks for mailbox passwords; it uses OAuth. Each provider needs an OAuth client
registered once by the developer. Put the values in `.env` (git-ignored).

### Gmail (Google Cloud)

1. console.cloud.google.com → create a project → **APIs & Services → Library** → enable **Gmail API**.
2. **OAuth consent screen** → User type **External** → keep **Testing** → add your Gmail under **Test users**.
   (Testing mode allows up to 100 test users without Google's verification. A public launch requires
   OAuth verification and an annual CASA assessment for these restricted scopes.)
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   Authorized redirect URI: `http://localhost:3000/api/oauth/gmail/callback`
4. Copy the values into `.env`: `GMAIL_CLIENT_ID=…` and `GMAIL_CLIENT_SECRET=…`

### Outlook (Microsoft Entra ID)

1. portal.azure.com → **Microsoft Entra ID → App registrations → New registration**.
   Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**.
   Redirect URI (Web): `http://localhost:3000/api/oauth/outlook/callback`
2. **Certificates & secrets → New client secret** → copy the secret **value**.
3. **API permissions → Microsoft Graph → Delegated**: `offline_access`, `User.Read`, `Mail.ReadWrite`.
   Never add `Mail.Send` — Replywise does not send email.
4. `.env`: `OUTLOOK_CLIENT_ID=<Application (client) ID>` and `OUTLOOK_CLIENT_SECRET=<secret value>`

Restart the dev server after editing `.env`, then open **Settings → Mailboxes**.

## Syncing mail in development

The worker syncs every active Gmail mailbox: the last 30 days of inbox threads on the first run,
then changes every 2 minutes (schedules are reconciled once a minute, so a new mailbox starts
within about a minute of connecting). Gmail calls are paced by quota cost (`GMAIL_COST`, about
90 units/s against Gmail's 6000 units/min per-user limit; a full thread fetch costs ~120), so the
first sync of a large inbox takes several minutes; threads appear in batches as they are saved.

```bash
docker compose up -d --wait
pnpm db:migrate
pnpm --filter @replywise/worker dev   # terminal 1 — needs GMAIL_CLIENT_ID/SECRET in .env to refresh tokens
pnpm --filter @replywise/web dev      # terminal 2
```

Message bodies are cached encrypted for `body_cache_days` (default 14) and refetched on demand
when you open an older thread. Replywise reads your mail and saves drafts; it never sends email without your confirmation.

## AI classification

Add your own Anthropic API key in **Settings → AI**. Replywise checks it against the Anthropic API, stores it encrypted, and shows only its last four characters.

Replywise sorts the inbox into Urgent, Important, Needs Reply, Informational and Low Priority. Settings → AI → Priority offers three options:

- **AI (recommended)**, the default: Claude sorts your mail with your Anthropic key (Claude Haiku costs about US$0.0002 per email). The worker scans every minute for inbox threads whose newest message arrived in the last 7 days and isn't yours, and classifies each one once per new message (urgency and importance from 1 to 5, whether it needs a reply, and up to three reasons). Until a thread is classified, rules give it a provisional score during sync; a rule never overwrites an AI insight for the same newest message. Auto-draft for Needs Reply runs only with AI.
- **Rules (free, basic)**: simple rules computed during sync, with no AI cost, from Gmail's labels (Important, starred), whether the mail was sent to you or only copied to you, automated senders (noreply, notifications, …) and bulk mail (messages with an unsubscribe link or list headers; only mail synced after M8 is detected), urgency words in the subject (urgent, ASAP, today, deadline, and Portuguese urgente, hoje, prazo) and whether you have written to the sender before. Switching to Rules re-scores your newest 1000 inbox threads at once, and threads already scored by AI converge to rules automatically, up to 200 a minute in total (one budget shared by all users, not per user).
- **Off**: no automatic sorting; saves all classification tokens. Nothing is classified or scored, existing scores stay as they are, and auto-draft does not run.

AI is the default because rules proved poor in real use: many marketing emails scored Needs Reply or Urgent, and marketing senders that send no list headers defeat the bulk-mail detection. Migration 0007 moves every user who was on Rules to AI (Rules had been the default since migration 0005; nobody had chosen it). Under AI without a valid key, the inbox shows an **Add key** prompt; choose Rules or Off to work without a key.

- Default classification model: Claude Haiku 5.5 (the cheapest). Claude Opus 5.5 is available in Settings for more capable classification and better explanations. A model already stored in your preferences is kept.
- Usage per task and model, with an estimate, is shown in Settings → AI.
- A rejected key pauses classification until you replace it.
- Email content is sent to Anthropic only for classification, as untrusted data with no tools; Replywise never sends email without your confirmation.

The worker needs no extra environment variables; keys are per user.

## Summaries and reply drafts

Open a thread and click **Summarize** for a short AI summary, or choose a tone, add optional instructions and click **Generate reply**. Edit the reply, **Regenerate** it, and click **Save to Gmail**: Replywise creates (or updates) a draft in the same Gmail conversation, with your signature appended. You can also send the reply from Replywise (see below).

- Writing preferences (default tone, reply model, signature, style notes, reply language) live in Settings → AI.
- Settings → Mailboxes has an optional per-mailbox **auto-draft for Needs Reply** (off by default): Replywise writes a draft in the app with your key for Needs Reply mail from the last 7 days, including when classification first runs; it reaches Gmail only when you click Save.
- Summaries and replies run in the worker with your key (Opus 5.5 at medium effort by default; Haiku 5.5 is cheaper). Usage appears in Settings → AI.

## Sending replies, Sent, Other and search

- **Send (Gmail only).** Under a draft, click **Send…**. The dialog shows the recipient, the subject and the start of the reply; **Send now** waits 10 seconds with an **Undo** button, then Replywise saves the Gmail draft and sends it with Gmail's send-draft call. Nothing is ever sent without that click: AI jobs and auto-draft never send. At most 20 sends per hour. If Gmail's answer is lost (timeout, 5xx), the reply is marked "may or may not have gone out" and is never retried automatically — check Gmail's Sent folder, then choose **Edit**.
- **Sent.** Sync now brings in the last 30 days of Inbox **and** Sent; the **Sent** view lists conversations you wrote in.
- **Other.** Gmail's Promotions, Social and Updates mail you never replied to is kept out of All mail and the AI tabs, is never auto-classified, and is listed under **Other** (with tab filters). Other lists inbox threads only; archived Promotions/Social/Updates mail is still found through search.
- **Search.** Press `/` (or use the box above the list) to search subjects, senders and previews of everything synced. **Search all of Gmail** runs your query (Gmail syntax) against the mailbox and lets you **Import** an older thread; it is limited to 30 requests per minute per user, shared by searches and imports. Message bodies are not searched locally.

No new Google scope is needed for sending: `gmail.compose` already allows sending drafts.

## Trash (M8)

- **Gmail only.** **Delete** in a thread, or tick up to 50 rows (once 50 are ticked, the other boxes are disabled with the note "Up to 50 at a time") and use **Delete selected** in All mail, the AI tabs, Other, Sent and search results; `#` does the same (ignored while typing). Conversations move to Gmail's **Trash** (recoverable there for 30 days); **Undo** stays available for 10 seconds and also puts the conversation back in Gmail's inbox (Gmail's untrash alone may leave it out), unless it only holds mail you sent. A conversation you had archived before deleting it therefore comes back to the inbox. If Gmail could not restore some conversations, the toast keeps **Undo** for those. Nothing is ever deleted permanently.
- Replywise asks Google for `gmail.modify` for this. Mailboxes connected before M8 keep syncing, drafting and sending; until you click **Reconnect** once in Settings → Mailboxes, their delete controls show "Reconnect Gmail to allow deleting".
- A thread is hidden only when it is in Trash and no longer in the inbox. Trashing a single message in Gmail keeps the conversation visible.
- A thread with a scheduled or in-progress send cannot be deleted: cancel the send first. Undo is not rate-limited; deleting is limited to 60 threads per user per fixed one-minute window (counted per clock minute, not as a sliding window).

## Limits and hardening (M7a)

- **AI limits per user and hour:** 30 summaries, 30 reply drafts (clicks plus auto-draft) and 300 classifications, counted from recorded usage plus requests still running. Over the limit, Summarize and Generate say "Hourly limit for this action reached — try again later" and nothing is charged; auto-draft and the classification scan simply wait for the window to free.
- **Content Security Policy:** every page gets a fresh nonce; scripts run only with it (`'strict-dynamic'`, no `'unsafe-inline'`). Because of the nonce, every page renders per request.
- **Client IP:** only the header named by `CLIENT_IP_HEADER` is trusted (Better Auth's rate limiter and the audit log). Unset locally, so no IP is read from headers; `x-forwarded-for` is never trusted on its own.
- **Background jobs:** if Redis does not take a job within 5 seconds, the action says "Background service unavailable — try again". AI actions (summary, reply draft) leave nothing pending. A send whose enqueue fails is undone; when it cannot be undone (the undo fails, or the worker already claimed the send), the action says the email may still be sent.
- **Logs:** the web app logs with pino like the worker: ids, fixed codes and error class names only.
