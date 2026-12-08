# M8 Trash and Rule-Based Priority Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users move Gmail conversations to Trash from Replywise (one or many, with a 10-second Undo), and sort the inbox with free, deterministic rules by default, keeping AI classification as an opt-in setting.

**Architecture:**
- Rules: a pure `prioritizeByRules` in `@replywise/core` returns scores whose `deriveCategory` is the rule's category, so `markThreadAnswered` and every list keep working. `@replywise/db` scores candidate threads (INBOX, not Other, newest message inbound) in SQL-bounded batches (`applyRuleInsights`), looking up "known correspondents" with one query per mailbox. Sync calls it inside `persistThreads`' transaction; switching Settings → AI → Priority to Rules recomputes the user's newest 1000 such threads in the same request. `thread_insights.source` (`'rules' | 'ai'`) decides who may overwrite what; the AI scan only lists users whose `user_preferences.prioritization` is `'ai'`.
- Trash: a separate `GmailModifyApi` (`threads/{id}/trash`, `/untrash`) in `@replywise/mail`; `moveThreads` in `@replywise/sync` checks ownership, the `gmail.modify` grant and running sends in one query, calls Gmail with concurrency 5 using `getValidAccessToken`, then relabels the local threads (`TRASH` in, `INBOX` out, and back). Web Server Actions add a 60-operations-per-minute Redis counter (fail closed) and audit rows. A client toast provider in the app layout shows "Moved to Trash — Undo" for 10 s across navigation.
- Permission: `GMAIL_SCOPES` gains `gmail.modify`, so the existing callback check requires it for new connections; old mailboxes stay `active` and show "Reconnect Gmail to allow deleting".

**Tech Stack:** pnpm 11 + Turborepo, TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Next.js 16.4 (cacheComponents), Drizzle 0.45 + postgres.js, Postgres 17, BullMQ / ioredis, Zod 4, Vitest, Playwright, Biome. No new npm packages.

**Spec:** `docs/superpowers/specs/2026-12-01-m8-trash-and-rule-priority-design.md` (binding).

## Global Constraints

### Toolchain and dependencies
- pnpm 11 + Turborepo; TS strict with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` (use conditional spreads; handle `undefined` from indexing).
- Next.js 16.4 with `cacheComponents`. The root layout sets `instant = false` and reads `headers()` outside `<Suspense>` for the CSP nonce: that is a recorded exception. Everywhere else, session/DB/`params`/`searchParams` reads go inside `<Suspense>`, and `await connection()` comes before `new Date()` in render. No `force-dynamic`. Read `apps/web/node_modules/next/dist/docs/` before touching Next APIs.
- Drizzle 0.45 + postgres.js; Postgres 17; BullMQ/ioredis; Zod 4; Vitest; Playwright e2e always with `--workers=1`; Biome (`pnpm lint` = `biome check .`, `pnpm format` writes fixes).
- **No new dependencies.** Never add pnpm `minimumReleaseAgeExclude`.

### Database
- Postgres 55P04: Drizzle applies all pending migrations in one transaction, so migration 0005 must not use enum values added in the same run (nor the `draft_status` values `scheduled`/`sending`/`sent`/`send_failed` in defaults, data or partial-index predicates). `thread_insights.source` and `user_preferences.prioritization` are `text` columns with CHECK constraints, not enums.
- The next migration is `0005`; generate it with drizzle-kit (Task 2) so the snapshot and `_journal.json` stay consistent.

### Security and data
- Every web query is scoped by the signed-in `userId`. Worker queries take ids from trusted payloads.
- Fixed error codes only: trash results use `not_allowed`, `send_in_progress`, `needs_reauth`, `rate_limited`, `gmail_error`.
- Never log bodies, recipients, subjects, tokens or search text. Log ids and the error class only (`errorFields(error)` in the web app).
- Trash: at most 50 threads per call; at most 60 trash/untrash thread operations per user per minute (Redis counter on the M6 limiter store, fail closed → `rate_limited`); threads whose reply draft is `scheduled` or `sending` are refused with `send_in_progress`.

### No-send guard (`packages/mail/src/no-send.test.ts`)
- Never write a slash directly followed by `send`, nor `/reply`, `/forward`, `drafts.send`, `messages.send`, `mail.send` or `sendMail`, in scanned files, **comments included**.
- Gmail `threads/{id}/trash` and `threads/{id}/untrash` are allowed; build the URL as `${base}/${encodeURIComponent(threadId)}/${action}`.

### Commits
- One commit per task, conventional message, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Git identity is already configured. Run `pnpm format` and `pnpm lint` before each commit.

### Machine and infrastructure
- About 8 GB RAM: no step starts a dev server.
- `next build` and e2e can be killed by Claude Code's memory reaper. Run them only when free memory is above about 2 GB (check with `powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,1)"`, which prints GB); otherwise leave them to the controller at final verification (Task 11).
- Postgres and Redis run from the main checkout's docker compose project (`D:\replywise`). Never run `docker compose` from a worktree. Integration tests need them up.
- `pnpm test:int` and e2e both use `replywise_test`: never run them at the same time.

---

## File map (M8)

```
packages/core/src/rules.ts NEW (+ rules.test.ts), mail.ts (+ mail.test.ts), index.ts      prioritizeByRules, PRIORITIZATIONS, INSIGHT_SOURCES, GMAIL_MODIFY_SCOPE, canTrashMailbox
packages/db/src/schema/{ai,mail}.ts, migrations/0005_trash_rule_priority.sql (+ meta, generated)  source, prioritization, nullable ai_provider, messages_account_from_user_idx
packages/db/src/queries/ai.ts (+ ai.int.test.ts)                                           get/setPrioritization, source on insights, scan filter
packages/db/src/queries/rules.ts NEW (+ rules.int.test.ts)                                 applyRuleInsights, switchPrioritization
packages/db/src/queries/trash.ts NEW (+ trash.int.test.ts), threads.ts, search.ts, audit.ts, mailboxes.ts, index.ts
packages/sync/src/persist.ts, thread-view.ts, trash.ts NEW (+ trash.int.test.ts), index.ts (+ sync-mailbox/thread-view int tests)
packages/mail/src/gmail.ts (+ gmail.test.ts), gmail-modify.ts NEW (+ gmail-modify.test.ts), index.ts
apps/worker/src/jobs/classify-thread.ts (+ classify.int.test.ts, generation.int.test.ts)
apps/web/src/app/(app)/settings/ai/{actions.ts, actions.test.ts NEW, page.tsx}, components/settings/ai-settings.tsx, lib/ai-messages.ts
apps/web/src/components/inbox/{ai-status-banner,thread-list,search-box}.tsx, components/thread/{insight-panel,thread-view}.tsx
apps/web/src/app/(app)/thread/trash-actions.ts NEW (+ test), lib/{trash-limit,trash-messages,keyboard,last-list}.ts NEW (+ tests)
apps/web/src/lib/{search-limit,search-limit.testing,redis-limiter,sync}.ts
apps/web/src/components/trash/{trash-toast,thread-selection,delete-thread-button}.tsx NEW (+ tests), app/(app)/layout.tsx, app/(app)/search/page.tsx
apps/web/src/components/mailboxes/mailbox-list.tsx
apps/web/e2e/{fake-gmail,seed}.ts, e2e/trash.spec.ts NEW, e2e/{ai,mailboxes}.spec.ts
README.md, docs/superpowers/specs/2026-11-15-replywise-design.md (§5 scopes), docs/superpowers/notes/2026-11-16-m2-followups.md
```

---

### Task 1: Rule-based priority in `@replywise/core`

**Files:**
- Create: `packages/core/src/rules.ts`
- Test: `packages/core/src/rules.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `InsightScores`, `deriveCategory` (`packages/core/src/categories.ts`), `EmailAddress` (`packages/core/src/mail.ts`).
- Produces (all exported from `@replywise/core`):
  - `PRIORITIZATIONS = ["rules", "ai"] as const`, `type Prioritization`, `DEFAULT_PRIORITIZATION: Prioritization = "rules"`, `isPrioritization(value: string): value is Prioritization`.
  - `INSIGHT_SOURCES = ["rules", "ai"] as const`, `type InsightSource`.
  - `RULES_MODEL = "rules"`, `RULES_VERSION = "rules-v1"` (stored in `thread_insights.model` / `prompt_version` for rule rows).
  - `interface RulesInput { mailboxEmail: string; labels: readonly string[]; from: EmailAddress; to: readonly EmailAddress[]; cc: readonly EmailAddress[]; subject: string; knownCorrespondent: boolean }`.
  - `interface RulesResult extends InsightScores { reasons: string[] }`.
  - `prioritizeByRules(input: RulesInput): RulesResult`, `hasUrgencyTerm(subject: string): boolean`, `isAutomatedSender(address: string): boolean`, `RULE_REASONS`, `knownCorrespondentReason(sender: string): string`.

**Score mapping (checked against `deriveCategory`: urgency ≥4 → urgent; importance ≥4 → important; needsReply → needs_reply; importance ≥2 → informational; else low):** the spec §3.1 table is correct as written. urgent (4, 4, nr) derives `urgent` by urgency; important (2, 4, nr) derives `important` before the needsReply check; needs_reply (2, 3, true); informational (1, 2, false); low (1, 1, false). `markThreadAnswered`'s SQL mirror maps them, with needsReply cleared, to urgent / important / informational / informational / low — the same as `deriveCategory`. A test asserts every result derives its rule's category.

- [ ] **Step 1: Write the failing tests**

Create `packages/core/src/rules.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { deriveCategory, type InboxCategory } from "./categories";
import {
  hasUrgencyTerm,
  isAutomatedSender,
  isPrioritization,
  knownCorrespondentReason,
  prioritizeByRules,
  RULE_REASONS,
  type RulesInput,
} from "./rules";

const ME = "me@gmail.com";
const ada = { name: "Ada Lovelace", address: "ada@client.com" };
const me = { name: null, address: ME };

function input(overrides: Partial<RulesInput> = {}): RulesInput {
  return {
    mailboxEmail: ME,
    labels: ["INBOX"],
    from: ada,
    to: [],
    cc: [],
    subject: "Hello",
    knownCorrespondent: false,
    ...overrides,
  };
}

const category = (overrides: Partial<RulesInput>): InboxCategory =>
  deriveCategory(prioritizeByRules(input(overrides)));

describe("prioritizeByRules", () => {
  it("urgent: an urgency term and the user in To", () => {
    const result = prioritizeByRules(input({ subject: "URGENTE: contrato", to: [me] }));
    expect(result).toEqual({
      urgency: 4,
      importance: 4,
      needsReply: true,
      reasons: [RULE_REASONS.urgentTerm, RULE_REASONS.direct],
    });
    expect(deriveCategory(result)).toBe("urgent");
  });

  it("urgent: an urgency term from a known correspondent while the user is only in Cc", () => {
    const result = prioritizeByRules(
      input({ subject: "Deadline tomorrow", cc: [me], knownCorrespondent: true }),
    );
    expect(result).toEqual({
      urgency: 4,
      importance: 4,
      needsReply: false,
      reasons: [RULE_REASONS.urgentTerm, knownCorrespondentReason("Ada Lovelace")],
    });
  });

  it("matches urgency terms as whole words, ignoring case and accents", () => {
    expect(hasUrgencyTerm("Reunião HOJE")).toBe(true);
    expect(hasUrgencyTerm("PRÁZO final")).toBe(true);
    expect(hasUrgencyTerm("asap!")).toBe(true);
    expect(hasUrgencyTerm("Today's agenda")).toBe(true);
    expect(hasUrgencyTerm("Urgently needed")).toBe(false);
    expect(hasUrgencyTerm("todayish")).toBe(false);
    expect(hasUrgencyTerm("Weekly report")).toBe(false);
  });

  it("ignores an urgency term when the user is neither in To nor a known correspondent", () => {
    expect(category({ subject: "URGENT offer", cc: [me] })).toBe("informational");
  });

  it("important: the Gmail IMPORTANT label, a star, or a known correspondent writing to the user", () => {
    expect(prioritizeByRules(input({ labels: ["INBOX", "IMPORTANT"], cc: [me] }))).toEqual({
      urgency: 2,
      importance: 4,
      needsReply: false,
      reasons: [RULE_REASONS.gmailImportant],
    });
    expect(prioritizeByRules(input({ labels: ["INBOX", "STARRED"] })).reasons).toEqual([
      RULE_REASONS.starred,
    ]);
    const known = prioritizeByRules(input({ to: [me], knownCorrespondent: true }));
    expect(known).toEqual({
      urgency: 2,
      importance: 4,
      needsReply: true,
      reasons: [knownCorrespondentReason("Ada Lovelace")],
    });
    // needsReply does not lower the category: importance 4 is checked first.
    expect(deriveCategory(known)).toBe("important");
  });

  it("puts urgent before important", () => {
    expect(category({ subject: "ASAP", to: [me], labels: ["INBOX", "IMPORTANT"] })).toBe(
      "urgent",
    );
  });

  it("needs_reply: a person wrote to the user directly", () => {
    expect(prioritizeByRules(input({ to: [me] }))).toEqual({
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
    });
  });

  it("informational: the user only in Cc, or an automated sender", () => {
    expect(prioritizeByRules(input({ cc: [me] }))).toEqual({
      urgency: 1,
      importance: 2,
      needsReply: false,
      reasons: [RULE_REASONS.ccOnly],
    });
    expect(
      prioritizeByRules(input({ to: [me], from: { name: "Shop", address: "noreply@shop.example" } })),
    ).toEqual({ urgency: 1, importance: 2, needsReply: false, reasons: [RULE_REASONS.automated] });
  });

  it("low_priority: everything else", () => {
    expect(prioritizeByRules(input())).toEqual({
      urgency: 1,
      importance: 1,
      needsReply: false,
      reasons: [RULE_REASONS.notDirect],
    });
  });

  it("compares the mailbox address case-insensitively and names the sender by address when unnamed", () => {
    expect(category({ to: [{ name: null, address: "Me@Gmail.com" }] })).toBe("needs_reply");
    const result = prioritizeByRules(
      input({ to: [me], knownCorrespondent: true, from: { name: null, address: "bo@x.com" } }),
    );
    expect(result.reasons).toEqual([knownCorrespondentReason("bo@x.com")]);
  });

  it("returns scores whose derived category is the rule's category", () => {
    const cases: Array<[Partial<RulesInput>, InboxCategory]> = [
      [{ subject: "hoje", to: [me] }, "urgent"],
      [{ labels: ["IMPORTANT"], to: [me] }, "important"],
      [{ labels: ["STARRED"] }, "important"],
      [{ to: [me] }, "needs_reply"],
      [{ cc: [me] }, "informational"],
      [{ from: { name: null, address: "alerts@bank.example" } }, "informational"],
      [{}, "low_priority"],
    ];
    for (const [overrides, expected] of cases) {
      expect(category(overrides), JSON.stringify(overrides)).toBe(expected);
    }
  });
});

describe("isAutomatedSender", () => {
  it("matches the automated local parts as whole segments, case-insensitively", () => {
    for (const address of [
      "noreply@x.com",
      "No-Reply@x.com",
      "donotreply@x.com",
      "do-not-reply@x.com",
      "notification@x.com",
      "notifications@x.com",
      "MAILER-DAEMON@x.com",
      "bounce-123@x.com",
      "newsletter@x.com",
      "alert@x.com",
      "alerts@x.com",
      "info+alerts@x.com",
      "team.no-reply@x.com",
    ]) {
      expect(isAutomatedSender(address), address).toBe(true);
    }
    for (const address of ["ada@x.com", "alerta@x.com", "bouncer@x.com", "notify@x.com"]) {
      expect(isAutomatedSender(address), address).toBe(false);
    }
  });
});

describe("isPrioritization", () => {
  it("accepts only rules and ai", () => {
    expect(isPrioritization("rules")).toBe(true);
    expect(isPrioritization("ai")).toBe(true);
    expect(isPrioritization("AI")).toBe(false);
    expect(isPrioritization("")).toBe(false);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/core test src/rules.test.ts`
Expected: FAIL — `Failed to resolve import "./rules"`.

- [ ] **Step 3: Implement the rules**

Create `packages/core/src/rules.ts`:
```ts
import type { InsightScores } from "./categories";
import type { EmailAddress } from "./mail";

/** How the inbox is sorted (spec M8 §3.3). Rules are the default for every user. */
export const PRIORITIZATIONS = ["rules", "ai"] as const;
export type Prioritization = (typeof PRIORITIZATIONS)[number];
export const DEFAULT_PRIORITIZATION: Prioritization = "rules";

export function isPrioritization(value: string): value is Prioritization {
  return (PRIORITIZATIONS as readonly string[]).includes(value);
}

/** Who wrote a thread_insights row. */
export const INSIGHT_SOURCES = ["rules", "ai"] as const;
export type InsightSource = (typeof INSIGHT_SOURCES)[number];

/** Stored in thread_insights.model and prompt_version for rule rows. */
export const RULES_MODEL = "rules";
export const RULES_VERSION = "rules-v1";

export interface RulesInput {
  /** The mailbox owner's address (the mailbox email). */
  mailboxEmail: string;
  /** Gmail labels of the thread. */
  labels: readonly string[];
  /** Newest message of the thread. Rules only run when it is inbound. */
  from: EmailAddress;
  to: readonly EmailAddress[];
  cc: readonly EmailAddress[];
  subject: string;
  /** The user has sent mail to this sender before, in this mailbox. */
  knownCorrespondent: boolean;
}

export interface RulesResult extends InsightScores {
  reasons: string[];
}

/** Fixed, human-readable reasons. Only the sender's name comes from synced data. */
export const RULE_REASONS = {
  urgentTerm: "The subject mentions urgency or a deadline",
  direct: "Sent directly to you",
  gmailImportant: "Gmail marked it as important",
  starred: "You starred it",
  person: "From a person, not an automated sender",
  ccOnly: "You are only in copy",
  automated: "Automated sender",
  notDirect: "Not addressed to you directly",
} as const;

export function knownCorrespondentReason(sender: string): string {
  return `You have written to ${sender} before`;
}

const URGENCY_TERMS = new Set(["urgente", "urgent", "asap", "hoje", "today", "prazo", "deadline"]);

/** Automated local parts, matched as a whole local part or a segment split by . + _ or -. */
const AUTOMATED_LOCAL_PART =
  /(?:^|[.+_-])(?:noreply|no-reply|donotreply|do-not-reply|notifications?|mailer-daemon|bounce|newsletter|alerts?)(?=$|[.+_-])/i;

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Whole-word, case- and accent-insensitive match against the urgency terms (spec M8 §3.1). */
export function hasUrgencyTerm(subject: string): boolean {
  return fold(subject)
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => URGENCY_TERMS.has(word));
}

export function isAutomatedSender(address: string): boolean {
  const at = address.lastIndexOf("@");
  return AUTOMATED_LOCAL_PART.test(at >= 0 ? address.slice(0, at) : address);
}

/**
 * Rule-based priority (spec M8 §3.1), first match wins. The scores are chosen so that
 * `deriveCategory(scores)` is the rule's category: urgent (4, 4), important (2, 4),
 * needs_reply (2, 3, true), informational (1, 2), low_priority (1, 1).
 */
export function prioritizeByRules(input: RulesInput): RulesResult {
  const me = input.mailboxEmail.trim().toLowerCase();
  const addressed = (list: readonly EmailAddress[]) =>
    list.some((a) => a.address.trim().toLowerCase() === me);
  const inTo = addressed(input.to);
  const inCc = addressed(input.cc);
  const automated = isAutomatedSender(input.from.address);
  const known = input.knownCorrespondent;
  const sender = (input.from.name?.trim() || input.from.address).slice(0, 80);
  // Rules only score a thread whose newest message is inbound, so that part of the Needs Reply
  // condition always holds here.
  const needsReply = inTo && !automated;

  if (hasUrgencyTerm(input.subject) && (inTo || known)) {
    return {
      urgency: 4,
      importance: 4,
      needsReply,
      reasons: [
        RULE_REASONS.urgentTerm,
        ...(inTo ? [RULE_REASONS.direct] : []),
        ...(known ? [knownCorrespondentReason(sender)] : []),
      ],
    };
  }

  const gmailImportant = input.labels.includes("IMPORTANT");
  const starred = input.labels.includes("STARRED");
  if (gmailImportant || starred || (known && inTo)) {
    return {
      urgency: 2,
      importance: 4,
      needsReply,
      reasons: [
        ...(gmailImportant ? [RULE_REASONS.gmailImportant] : []),
        ...(starred ? [RULE_REASONS.starred] : []),
        ...(known && inTo ? [knownCorrespondentReason(sender)] : []),
      ],
    };
  }

  if (needsReply) {
    return {
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
    };
  }

  const ccOnly = inCc && !inTo;
  if (ccOnly || automated) {
    return {
      urgency: 1,
      importance: 2,
      needsReply: false,
      reasons: [
        ...(ccOnly ? [RULE_REASONS.ccOnly] : []),
        ...(automated ? [RULE_REASONS.automated] : []),
      ],
    };
  }

  return { urgency: 1, importance: 1, needsReply: false, reasons: [RULE_REASONS.notDirect] };
}
```

In `packages/core/src/index.ts` add the line `export * from "./rules";` after `export * from "./mail";`.

- [ ] **Step 4: Run the core tests**

Run: `pnpm --filter @replywise/core test`
Expected: PASS (all files, including `rules.test.ts` and the existing `categories.test.ts`).

- [ ] **Step 5: Typecheck, format, lint and commit**

Run: `pnpm --filter @replywise/core typecheck && pnpm format && pnpm lint`
Expected: no errors.

```bash
git add packages/core/src/rules.ts packages/core/src/rules.test.ts packages/core/src/index.ts
git commit -m "feat(core): rule-based priority with scores that derive the rule's category

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Insight source, the prioritization preference and the AI scan (migration 0005)

**Files:**
- Modify: `packages/db/src/schema/ai.ts` (`threadInsights`, `userPreferences`), `packages/db/src/schema/mail.ts` (`messages` index)
- Create (generated): `packages/db/migrations/0005_trash_rule_priority.sql`, `packages/db/migrations/meta/0005_snapshot.json`, `_journal.json` entry
- Modify: `packages/db/src/queries/ai.ts`
- Test: `packages/db/src/queries/ai.int.test.ts`
- Modify: `apps/worker/src/jobs/classify-thread.ts`
- Test: `apps/worker/src/classify.int.test.ts`, `apps/worker/src/generation.int.test.ts`

**Interfaces:**
- Consumes: `Prioritization`, `DEFAULT_PRIORITIZATION`, `InsightSource` (Task 1).
- Produces:
  - Schema: `threadInsights.source: InsightSource` (text, not null, default `'ai'`, CHECK `in ('rules','ai')`); `threadInsights.aiProvider` becomes nullable with CHECK `source = 'rules' or ai_provider is not null`; `userPreferences.prioritization: Prioritization` (text, not null, default `'rules'`, CHECK); index `messages_account_from_user_idx` on `messages(mail_account_id) where is_from_user`.
  - `getPrioritization(db: DbExecutor, userId: string): Promise<Prioritization>` (no row → `"rules"`), `setPrioritization(db: DbExecutor, userId: string, value: Prioritization): Promise<void>`.
  - `upsertThreadInsight` always writes `source: "ai"`; `ThreadInsight` gains `source: InsightSource` (read by `getThreadInsight`).
  - `listThreadsPendingClassification` lists only users whose `prioritization = 'ai'`, and also lists threads whose insight has `source = 'rules'` for the newest message.
  - Worker `classify-thread`: no AI call unless the owner's prioritization is `ai`; an existing `source = 'rules'` insight for the same message is replaced.

- [ ] **Step 1: Write the failing DB tests**

In `packages/db/src/queries/ai.int.test.ts`:

(a) Change the imports: `import { aiUsageEvents } from "../schema/ai";` becomes `import { aiUsageEvents, threadInsights } from "../schema/ai";`; add `pgErrorCode,` to the `"../testing"` import list (after `insertUser,`); add `getPrioritization,` (after `getClassificationModel,`) and `setPrioritization,` (after `setClassificationModel,`) to the `"./ai"` import list.

(b) Replace the `validKey` helper with:
```ts
async function validKey(userId: string) {
  await saveAiCredential(db, {
    userId,
    keyCiphertext: Buffer.from("ct"),
    keyHint: "abcd",
    status: "valid",
    lastValidatedAt: now,
  });
  // Spec M8 §3.3: the scan only serves users who chose AI priority.
  await setPrioritization(db, userId, "ai");
}
```

(c) Append:
```ts
describe("prioritization preference and insight source (spec M8 §3.3)", () => {
  it("defaults to rules and stores the user's choice", async () => {
    const alice = await insertUser(db);
    expect(await getPrioritization(db, alice.id)).toBe("rules");
    await setPrioritization(db, alice.id, "ai");
    expect(await getPrioritization(db, alice.id)).toBe("ai");
    await setPrioritization(db, alice.id, "rules");
    expect(await getPrioritization(db, alice.id)).toBe("rules");
  });

  it("lists nothing for users on Rules, even with a valid key", async () => {
    const alice = await insertUser(db);
    const box = await insertMailAccount(db, alice.id);
    await inboxThread(box.id, new Date(now.getTime() - DAY));
    await validKey(alice.id);
    expect(await listThreadsPendingClassification(db, since)).toHaveLength(1);
    await setPrioritization(db, alice.id, "rules");
    expect(await listThreadsPendingClassification(db, since)).toEqual([]);
  });

  it("re-lists a thread whose insight for the newest message came from rules", async () => {
    const alice = await insertUser(db);
    const box = await insertMailAccount(db, alice.id);
    const { thread, message } = await inboxThread(box.id, new Date(now.getTime() - DAY));
    await validKey(alice.id);
    await db.insert(threadInsights).values({
      threadId: thread.id,
      category: "needs_reply",
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: ["Sent directly to you"],
      classifiedThroughMessageId: message.id,
      source: "rules",
      aiProvider: null,
      model: "rules",
      promptVersion: "rules-v1",
    });
    expect((await listThreadsPendingClassification(db, since)).map((r) => r.threadId)).toEqual([
      thread.id,
    ]);
    await upsertThreadInsight(db, {
      threadId: thread.id,
      category: "important",
      urgency: 2,
      importance: 4,
      needsReply: false,
      reasons: ["From your manager."],
      classifiedThroughMessageId: message.id,
      aiProvider: "anthropic",
      model: "claude-opus-5-5",
      promptVersion: "classify-v1",
    });
    expect(await getThreadInsight(db, thread.id)).toMatchObject({ source: "ai" });
    expect(await listThreadsPendingClassification(db, since)).toEqual([]);
  });

  it("rejects an unknown source and an AI row without a provider", async () => {
    const alice = await insertUser(db);
    const box = await insertMailAccount(db, alice.id);
    const { thread, message } = await inboxThread(box.id, new Date(now.getTime() - DAY));
    const base = {
      threadId: thread.id,
      category: "low_priority" as const,
      urgency: 1,
      importance: 1,
      needsReply: false,
      reasons: [],
      classifiedThroughMessageId: message.id,
      model: "rules",
      promptVersion: "rules-v1",
    };
    const bad = await db
      .insert(threadInsights)
      .values({ ...base, source: "magic" as "rules", aiProvider: null })
      .catch((error: unknown) => error);
    expect(pgErrorCode(bad)).toBe("23514");
    const noProvider = await db
      .insert(threadInsights)
      .values({ ...base, source: "ai", aiProvider: null })
      .catch((error: unknown) => error);
    expect(pgErrorCode(noProvider)).toBe("23514");
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/db test:int src/queries/ai.int.test.ts`
Expected: FAIL — TypeScript/Vitest errors that `setPrioritization` and `getPrioritization` are not exported (and `source` is not a column).

- [ ] **Step 3: Change the schema**

In `packages/db/src/schema/ai.ts`:
- change the core import to `import { DEFAULT_AI_MODELS, type InsightSource, type Prioritization } from "@replywise/core";`
- in `threadInsights`, replace `aiProvider: aiProviderEnum("ai_provider").notNull(),` with:
```ts
    /** Null for rule rows (spec M8 §3.3). */
    aiProvider: aiProviderEnum("ai_provider"),
```
- in `threadInsights`, add after `promptVersion: text("prompt_version").notNull(),`:
```ts
    /** Who wrote the row: rules during sync, or the AI scan (spec M8 §3.3). */
    source: text("source").$type<InsightSource>().notNull().default("ai"),
```
- replace the `threadInsights` constraint list with:
```ts
  (t) => [
    index("thread_insights_category_idx").on(t.category),
    check("thread_insights_urgency_range", sql`${t.urgency} between 1 and 5`),
    check("thread_insights_importance_range", sql`${t.importance} between 1 and 5`),
    check("thread_insights_source_check", sql`${t.source} in ('rules', 'ai')`),
    check(
      "thread_insights_ai_provider_check",
      sql`${t.source} = 'rules' or ${t.aiProvider} is not null`,
    ),
  ],
```
- in `userPreferences`, add after `bodyCacheDays: …,`:
```ts
    /** Inbox priority: free rules (default) or AI classification with the user's key. */
    prioritization: text("prioritization").$type<Prioritization>().notNull().default("rules"),
```
- replace the `userPreferences` constraint list with:
```ts
  (t) => [
    check("user_preferences_body_cache_days_range", sql`${t.bodyCacheDays} between 1 and 30`),
    check("user_preferences_prioritization_check", sql`${t.prioritization} in ('rules', 'ai')`),
  ],
```

In `packages/db/src/schema/mail.ts`, add to the `messages` index list after `messages_body_expires_idx`:
```ts
    // "Known correspondent" lookups scan only the user's own sent messages (spec M8 §3.1).
    index("messages_account_from_user_idx")
      .on(t.mailAccountId)
      .where(sql`${t.isFromUser}`),
```

- [ ] **Step 4: Generate migration 0005**

Run: `pnpm --filter @replywise/db generate --name trash_rule_priority`
Expected: `migrations/0005_trash_rule_priority.sql`, `migrations/meta/0005_snapshot.json` and a `_journal.json` entry with tag `0005_trash_rule_priority`; no rename prompt. The SQL contains these statements (order may differ):
```sql
ALTER TABLE "thread_insights" ALTER COLUMN "ai_provider" DROP NOT NULL;
ALTER TABLE "thread_insights" ADD COLUMN "source" text DEFAULT 'ai' NOT NULL;
ALTER TABLE "user_preferences" ADD COLUMN "prioritization" text DEFAULT 'rules' NOT NULL;
CREATE INDEX "messages_account_from_user_idx" ON "messages" USING btree ("mail_account_id") WHERE "messages"."is_from_user";
ALTER TABLE "thread_insights" ADD CONSTRAINT "thread_insights_source_check" CHECK ("thread_insights"."source" in ('rules', 'ai'));
ALTER TABLE "thread_insights" ADD CONSTRAINT "thread_insights_ai_provider_check" CHECK ("thread_insights"."source" = 'rules' or "thread_insights"."ai_provider" is not null);
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_prioritization_check" CHECK ("user_preferences"."prioritization" in ('rules', 'ai'));
```
If any other statement appears, stop: the schema edit touched something else. Then prepend these comment lines to the SQL file (comments only; do not edit the statements):
```sql
-- M8: existing insights keep source 'ai' (the column default); every user, existing ones
-- included, starts on rule-based priority. Text + CHECK instead of enums: no enum value is added,
-- so nothing here can hit Postgres 55P04 when Drizzle applies pending migrations in one transaction.
```

- [ ] **Step 5: Implement the queries**

In `packages/db/src/queries/ai.ts`:
- change the core import to:
```ts
import {
  AI_HOURLY_LIMITS,
  type AiProviderId,
  type AiTask,
  DEFAULT_AI_MODELS,
  DEFAULT_PRIORITIZATION,
  type InboxCategory,
  type InsightSource,
  type MailProviderId,
  type Prioritization,
} from "@replywise/core";
```
- add after `setClassificationModel`:
```ts
/** Inbox priority (spec M8 §3.3); users without a preferences row are on rules. */
export async function getPrioritization(db: DbExecutor, userId: string): Promise<Prioritization> {
  const [row] = await db
    .select({ value: userPreferences.prioritization })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId));
  return row?.value ?? DEFAULT_PRIORITIZATION;
}

export async function setPrioritization(
  db: DbExecutor,
  userId: string,
  value: Prioritization,
): Promise<void> {
  await db
    .insert(userPreferences)
    .values({ userId, prioritization: value })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { prioritization: value, updatedAt: new Date() },
    });
}
```
- in `upsertThreadInsight`, replace the insert with:
```ts
  await db
    .insert(threadInsights)
    .values({ ...input, source: "ai" })
    .onConflictDoUpdate({
      target: threadInsights.threadId,
      set: { ...rest, source: "ai", updatedAt: new Date() },
    });
```
- add `source: InsightSource;` to the `ThreadInsight` interface after `model: string;`, and `source: threadInsights.source,` to the select in `getThreadInsight` after `model: threadInsights.model,`.
- in `listThreadsPendingClassification`, replace the doc comment's first sentence with "Inbox threads of users who chose AI priority (spec M8 §3.3) whose last message is at or after `since`, whose newest message is not from the user, that are not Other (spec M6 §4), and whose insight is missing, older than that message, or written by rules, whose owner has a valid key on an active mailbox." and change the SQL:
  - after the `join ${aiCredentials} c … c.status = 'valid'` lines add:
```sql
    join ${userPreferences} up on up.user_id = ma.user_id and up.prioritization = 'ai'
```
  - replace `and (ti.thread_id is null or ti.classified_through_message_id <> latest.id)` with:
```sql
      and (ti.thread_id is null or ti.source = 'rules' or ti.classified_through_message_id <> latest.id)
```

- [ ] **Step 6: Run the DB integration tests**

Run: `pnpm --filter @replywise/db test:int src/queries/ai.int.test.ts`
Expected: PASS (the migration runs in `setupTestDb`).

- [ ] **Step 7: Write the failing worker tests**

In `apps/worker/src/classify.int.test.ts`:
- add `setPrioritization,` and `threadInsights,` to the `@replywise/db` import.
- in `seed()`, after the `saveAiCredential` call, add:
```ts
  await setPrioritization(db, alice.id, "ai");
```
- in "skips users at the hourly classify limit and keeps other users going" and in "trims a user close to the classify limit to the remaining budget", after Bob's `saveAiCredential(…)` call add:
```ts
    await setPrioritization(db, bob.id, "ai");
```
- append inside `describe("classifyThreadHandler", …)`:
```ts
  it("makes no AI call when the user chose Rules since the scan", async () => {
    const { db } = handle;
    const { alice, thread, m1 } = await seed();
    await setPrioritization(db, alice.id, "rules");
    const ai = createFakeAiProvider({
      result: { urgency: 1, importance: 1, needsReply: false, reasons: ["x"] },
    });
    await classifyThreadHandler({ db, encryptor, ai, logger })(
      { threadId: thread.id, messageId: m1.id },
      ctx,
    );
    expect(ai.calls).toHaveLength(0);
    expect(await getThreadInsight(db, thread.id)).toBeNull();
  });

  it("replaces a rule insight for the same message with the AI result", async () => {
    const { db } = handle;
    const { thread, m1 } = await seed();
    await db.insert(threadInsights).values({
      threadId: thread.id,
      category: "needs_reply",
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: ["Sent directly to you"],
      classifiedThroughMessageId: m1.id,
      source: "rules",
      aiProvider: null,
      model: "rules",
      promptVersion: "rules-v1",
    });
    const ai = createFakeAiProvider({
      result: { urgency: 1, importance: 2, needsReply: false, reasons: ["Just an update."] },
    });
    await classifyThreadHandler({ db, encryptor, ai, logger })(
      { threadId: thread.id, messageId: m1.id },
      ctx,
    );
    expect(ai.calls).toHaveLength(1);
    expect(await getThreadInsight(db, thread.id)).toMatchObject({
      source: "ai",
      category: "informational",
      reasons: ["Just an update."],
    });
  });
```
- append inside `describe("enqueueClassificationsHandler", …)`:
```ts
  it("enqueues nothing for users on Rules (spec M8 §3.3)", async () => {
    const { db } = handle;
    const { alice } = await seed();
    await setPrioritization(db, alice.id, "rules");
    const enqueued: unknown[] = [];
    const queue = {
      async enqueue(name: string) {
        enqueued.push(name);
      },
    } as unknown as JobQueue;
    await enqueueClassificationsHandler({ db, queue, logger })({}, ctx);
    expect(enqueued).toEqual([]);
  });
```

In `apps/worker/src/generation.int.test.ts`: add `setPrioritization,` to the `@replywise/db` import and, in `seed()`, after the `setWritingPreferences(…)` call, add:
```ts
  // The auto-draft tests run classification, which needs AI priority (spec M8 §3.3).
  await setPrioritization(db, user.id, "ai");
```

- [ ] **Step 8: Run them to verify the new ones fail**

Run: `pnpm --filter @replywise/worker test:int src/classify.int.test.ts`
Expected: FAIL — "makes no AI call when the user chose Rules since the scan" (`ai.calls` has length 1) and "replaces a rule insight for the same message with the AI result" (`ai.calls` has length 0); the others pass.

- [ ] **Step 9: Guard the classification job**

In `apps/worker/src/jobs/classify-thread.ts`, add `getPrioritization,` to the `@replywise/db` import and replace:
```ts
  const existing = await getThreadInsight(deps.db, threadId);
  if (existing?.classifiedThroughMessageId === latest.id) return;
```
with:
```ts
  // The user switched to Rules after the scan (spec M8 §3.3): no paid call.
  if ((await getPrioritization(deps.db, source.userId)) !== "ai") return;
  const existing = await getThreadInsight(deps.db, threadId);
  // An AI insight for this message is final; a rule insight for it is what AI replaces.
  if (existing?.source === "ai" && existing.classifiedThroughMessageId === latest.id) return;
```

- [ ] **Step 10: Run the worker and DB integration suites**

Run: `pnpm --filter @replywise/worker test:int && pnpm --filter @replywise/db test:int`
Expected: PASS.

- [ ] **Step 11: Typecheck, format, lint and commit**

Run: `pnpm typecheck && pnpm format && pnpm lint`
Expected: no errors. (`apps/web/e2e/seed.ts` still passes `aiProvider: "anthropic"`; the column is merely nullable now.)

```bash
git add packages/db/src/schema packages/db/migrations packages/db/src/queries/ai.ts packages/db/src/queries/ai.int.test.ts apps/worker/src/jobs/classify-thread.ts apps/worker/src/classify.int.test.ts apps/worker/src/generation.int.test.ts
git commit -m "feat(db): insight source, prioritization preference and AI scan only for AI users

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Rule scoring queries in `@replywise/db`

**Files:**
- Create: `packages/db/src/queries/rules.ts`
- Test: `packages/db/src/queries/rules.int.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**
- Consumes: `prioritizeByRules`, `deriveCategory`, `RULES_MODEL`, `RULES_VERSION`, `Prioritization` (Task 1); `threadInsights.source`, nullable `aiProvider`, `messages_account_from_user_idx`, `setPrioritization` (Task 2); `otherThreadSql` (`packages/db/src/queries/threads.ts`).
- Produces (exported from `@replywise/db`):
  - `RULES_RECOMPUTE_LIMIT = 1000`.
  - `interface RuleCandidate { threadId: string; mailAccountId: string; mailboxEmail: string; labels: string[]; messageId: string; from: EmailAddress; to: EmailAddress[]; cc: EmailAddress[]; subject: string }`.
  - `listRuleCandidates(db: DbExecutor, userId: string, options: { threadIds: readonly string[] | null; limit: number }): Promise<RuleCandidate[]>` — the user's INBOX threads that are not Other and whose newest message (by `sent_at`, then `id`) is inbound, newest first.
  - `listKnownCorrespondents(db: DbExecutor, mailAccountId: string, addresses: readonly string[]): Promise<Set<string>>` — lower-cased addresses the user has sent mail to (To or Cc) from that mailbox.
  - `interface RuleInsightWrite { threadId: string; category: InboxCategory; urgency: number; importance: number; needsReply: boolean; reasons: string[]; classifiedThroughMessageId: string }`.
  - `upsertRuleInsights(db: DbExecutor, rows: readonly RuleInsightWrite[], options: { overwriteAi: boolean }): Promise<void>` — `overwriteAi: false` keeps an AI row for the same newest message.
  - `applyRuleInsights(db: DbExecutor, input: { userId: string; threadIds: readonly string[] | null; overwriteAi: boolean }): Promise<number>` — scores and writes candidates; `threadIds: null` means the newest `RULES_RECOMPUTE_LIMIT`; returns the number of candidates scored.
  - `switchPrioritization(db: Db, userId: string, value: Prioritization): Promise<number>` — saves the preference and, for `"rules"`, re-scores in the same transaction.

**Decision (spec §3.2, switching to Rules):** recompute synchronously in the Server Action, bounded to the newest 1000 candidate threads, in one transaction with the preference write. Sync keeps at most about 300 threads per backfill, so 1000 covers a normal mailbox; it needs no new job type and no queue (so no `queue_unavailable` path), and the user sees rule categories on the next render. Threads beyond the cap keep their row until their next message.

**Decision (knownCorrespondent):** one query per mailbox per batch: `jsonb_array_elements(to_addresses || cc_addresses)` over the user's own messages (`is_from_user = true`, served by the new partial index `messages_account_from_user_idx`), filtered to the batch's lower-cased sender addresses.

- [ ] **Step 1: Write the failing tests**

Create `packages/db/src/queries/rules.int.test.ts`:
```ts
import {
  deriveCategory,
  type EmailAddress,
  knownCorrespondentReason,
  RULE_REASONS,
} from "@replywise/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "../testing";
import {
  getPrioritization,
  getThreadInsight,
  markThreadAnswered,
  setPrioritization,
  upsertThreadInsight,
} from "./ai";
import { applyRuleInsights, listKnownCorrespondents, switchPrioritization } from "./rules";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

const ME = "me@gmail.com";
const me: EmailAddress = { name: null, address: ME };
const ada: EmailAddress = { name: "Ada", address: "ada@client.com" };
const T = new Date("2026-12-01T10:00:00Z");

async function mailbox() {
  const user = await insertUser(db);
  const box = await insertMailAccount(db, user.id, { emailAddress: ME });
  return { userId: user.id, boxId: box.id };
}

async function thread(
  boxId: string,
  input: {
    labels?: string[];
    from?: EmailAddress;
    to?: EmailAddress[];
    cc?: EmailAddress[];
    subject?: string;
    fromUser?: boolean;
  } = {},
) {
  const subject = input.subject ?? "Hello";
  const t = await insertThread(db, boxId, {
    providerLabels: input.labels ?? ["INBOX"],
    lastMessageAt: T,
    subject,
  });
  const m = await insertMessage(db, t.id, boxId, {
    fromAddress: input.from ?? ada,
    toAddresses: input.to ?? [me],
    ccAddresses: input.cc ?? [],
    subject,
    sentAt: T,
    isFromUser: input.fromUser ?? false,
  });
  return { threadId: t.id, messageId: m.id };
}

const aiInsight = (threadId: string, messageId: string) => ({
  threadId,
  category: "low_priority" as const,
  urgency: 1,
  importance: 1,
  needsReply: false,
  reasons: ["Newsletter."],
  classifiedThroughMessageId: messageId,
  aiProvider: "anthropic" as const,
  model: "claude-haiku-5-5",
  promptVersion: "classify-v1",
});

describe("applyRuleInsights", () => {
  it("scores INBOX threads that are not Other and whose newest message is inbound", async () => {
    const { userId, boxId } = await mailbox();
    const direct = await thread(boxId);
    const flagged = await thread(boxId, { labels: ["IMPORTANT", "INBOX"], to: [], cc: [me] });
    const promo = await thread(boxId, { labels: ["CATEGORY_PROMOTIONS", "INBOX"] });
    const archived = await thread(boxId, { labels: [] });
    const replied = await thread(boxId);
    await insertMessage(db, replied.threadId, boxId, {
      fromAddress: me,
      toAddresses: [ada],
      sentAt: new Date(T.getTime() + 60_000),
      isFromUser: true,
    });

    expect(await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true })).toBe(2);

    expect(await getThreadInsight(db, direct.threadId)).toMatchObject({
      category: "needs_reply",
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
      classifiedThroughMessageId: direct.messageId,
      source: "rules",
      model: "rules",
    });
    expect(await getThreadInsight(db, flagged.threadId)).toMatchObject({
      category: "important",
      needsReply: false,
      reasons: [RULE_REASONS.gmailImportant],
    });
    for (const skipped of [promo, archived, replied]) {
      expect(await getThreadInsight(db, skipped.threadId)).toBeNull();
    }
  });

  it("recognises a sender the user has written to, in the same mailbox only", async () => {
    const { userId, boxId } = await mailbox();
    const other = await mailbox();
    const incoming = await thread(boxId);
    // The user's own earlier mail to Ada, in a Sent-only thread of the same mailbox.
    await thread(boxId, {
      labels: ["SENT"],
      from: me,
      to: [{ name: "Ada", address: "ADA@client.com" }],
      fromUser: true,
    });
    // Another user writing to Ada must not count.
    await thread(other.boxId, { labels: ["SENT"], from: me, to: [ada], fromUser: true });

    expect([...(await listKnownCorrespondents(db, boxId, ["Ada@Client.com", "bo@x.com"]))]).toEqual(
      ["ada@client.com"],
    );
    expect(await listKnownCorrespondents(db, boxId, [])).toEqual(new Set());
    await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true });
    expect(await getThreadInsight(db, incoming.threadId)).toMatchObject({
      category: "important",
      needsReply: true,
      reasons: [knownCorrespondentReason("Ada")],
    });
  });

  it("keeps a current AI insight unless told to overwrite, and always replaces a stale one", async () => {
    const { userId, boxId } = await mailbox();
    const t = await thread(boxId);
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));

    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: false });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "ai",
      category: "low_priority",
    });

    const newer = await insertMessage(db, t.threadId, boxId, {
      fromAddress: ada,
      toAddresses: [me],
      sentAt: new Date(T.getTime() + 60_000),
    });
    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: false });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
      classifiedThroughMessageId: newer.id,
    });

    await upsertThreadInsight(db, aiInsight(t.threadId, newer.id));
    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: true });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "rules" });
  });

  it("limits a run to the given thread ids and to the user's own threads", async () => {
    const { userId, boxId } = await mailbox();
    const bob = await mailbox();
    const a = await thread(boxId);
    const b = await thread(boxId);
    const bobs = await thread(bob.boxId);
    expect(
      await applyRuleInsights(db, {
        userId,
        threadIds: [a.threadId, bobs.threadId],
        overwriteAi: true,
      }),
    ).toBe(1);
    expect(await getThreadInsight(db, b.threadId)).toBeNull();
    expect(await getThreadInsight(db, bobs.threadId)).toBeNull();
    expect(await applyRuleInsights(db, { userId, threadIds: [], overwriteAi: true })).toBe(0);
  });
});

describe("switchPrioritization", () => {
  it("re-scores AI rows when switching to rules and leaves them when switching to ai", async () => {
    const { userId, boxId } = await mailbox();
    const t = await thread(boxId);
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));

    expect(await switchPrioritization(db, userId, "ai")).toBe(0);
    expect(await getPrioritization(db, userId)).toBe("ai");
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "ai" });

    expect(await switchPrioritization(db, userId, "rules")).toBe(1);
    expect(await getPrioritization(db, userId)).toBe("rules");
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
    });
  });
});

describe("markThreadAnswered on rule rows", () => {
  it("clears needsReply and keeps the category deriveCategory gives", async () => {
    const { userId, boxId } = await mailbox();
    const urgent = await thread(boxId, { subject: "ASAP please" });
    const important = await thread(boxId, { labels: ["IMPORTANT", "INBOX"] });
    const needsReply = await thread(boxId);
    await setPrioritization(db, userId, "rules");
    await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true });
    for (const t of [urgent, important, needsReply]) await markThreadAnswered(db, t.threadId);
    const expected = [
      [urgent, { urgency: 4, importance: 4 }],
      [important, { urgency: 2, importance: 4 }],
      [needsReply, { urgency: 2, importance: 3 }],
    ] as const;
    for (const [t, scores] of expected) {
      expect(await getThreadInsight(db, t.threadId)).toMatchObject({
        needsReply: false,
        category: deriveCategory({ ...scores, needsReply: false }),
      });
    }
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/db test:int src/queries/rules.int.test.ts`
Expected: FAIL — `Failed to resolve import "./rules"`.

- [ ] **Step 3: Implement the queries**

Create `packages/db/src/queries/rules.ts`:
```ts
import {
  deriveCategory,
  type EmailAddress,
  type InboxCategory,
  type Prioritization,
  prioritizeByRules,
  RULES_MODEL,
  RULES_VERSION,
} from "@replywise/core";
import { sql } from "drizzle-orm";
import type { Db, DbExecutor } from "../client";
import { threadInsights } from "../schema/ai";
import { mailAccounts, messages, threads } from "../schema/mail";
import { setPrioritization } from "./ai";
import { otherThreadSql } from "./threads";

/** Threads re-scored when a user switches to Rules, newest first (spec M8 §3.2). */
export const RULES_RECOMPUTE_LIMIT = 1000;
/** Rows per INSERT … ON CONFLICT statement. */
const WRITE_CHUNK = 200;

export interface RuleCandidate {
  threadId: string;
  mailAccountId: string;
  mailboxEmail: string;
  labels: string[];
  /** The newest message, which is inbound. */
  messageId: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  subject: string;
}

/**
 * The user's INBOX threads that are not Other (spec M6 §4) and whose newest message is not the
 * user's: the threads rules may score (spec M8 §3.2). Threads the user answered last keep the
 * answered-thread recompute (`markThreadAnswered`). Newest first.
 */
export async function listRuleCandidates(
  db: DbExecutor,
  userId: string,
  options: { threadIds: readonly string[] | null; limit: number },
): Promise<RuleCandidate[]> {
  if (options.threadIds?.length === 0 || options.limit <= 0) return [];
  const only = options.threadIds
    ? sql`and t.id in (${sql.join(
        options.threadIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql``;
  const rows = await db.execute<{
    thread_id: string;
    mail_account_id: string;
    mailbox_email: string;
    labels: string[];
    message_id: string;
    from_address: EmailAddress;
    to_addresses: EmailAddress[];
    cc_addresses: EmailAddress[];
    subject: string;
  }>(sql`
    select t.id as thread_id, t.mail_account_id, ma.email_address as mailbox_email,
      t.provider_labels as labels, latest.id as message_id, latest.from_address,
      latest.to_addresses, latest.cc_addresses, latest.subject
    from ${threads} t
    join ${mailAccounts} ma on ma.id = t.mail_account_id
    cross join lateral (
      select m.id, m.from_address, m.to_addresses, m.cc_addresses, m.subject, m.is_from_user
      from ${messages} m
      where m.thread_id = t.id
      order by m.sent_at desc, m.id desc
      limit 1
    ) latest
    where ma.user_id = ${userId}
      and t.provider_labels @> array['INBOX']::text[]
      and not ${otherThreadSql(sql`t.id`, sql`t.provider_labels`)}
      and latest.is_from_user = false
      ${only}
    order by t.last_message_at desc
    limit ${options.limit}
  `);
  return [...rows].map((r) => ({
    threadId: r.thread_id,
    mailAccountId: r.mail_account_id,
    mailboxEmail: r.mailbox_email,
    labels: r.labels,
    messageId: r.message_id,
    from: r.from_address,
    to: r.to_addresses,
    cc: r.cc_addresses,
    subject: r.subject,
  }));
}

/**
 * Of `addresses`, the lower-cased ones the user has sent mail to (To or Cc) from this mailbox.
 * Reads only the user's own messages (`messages_account_from_user_idx`).
 */
export async function listKnownCorrespondents(
  db: DbExecutor,
  mailAccountId: string,
  addresses: readonly string[],
): Promise<Set<string>> {
  const wanted = [...new Set(addresses.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length === 0) return new Set();
  const rows = await db.execute<{ address: string }>(sql`
    select distinct lower(r.value ->> 'address') as address
    from ${messages} m
    cross join lateral jsonb_array_elements(m.to_addresses || m.cc_addresses) r
    where m.mail_account_id = ${mailAccountId}
      and m.is_from_user = true
      and lower(r.value ->> 'address') in (${sql.join(
        wanted.map((a) => sql`${a}`),
        sql`, `,
      )})
  `);
  return new Set([...rows].map((r) => r.address));
}

export interface RuleInsightWrite {
  threadId: string;
  category: InboxCategory;
  urgency: number;
  importance: number;
  needsReply: boolean;
  reasons: string[];
  classifiedThroughMessageId: string;
}

/**
 * Writes rule rows (source 'rules', no AI provider). With `overwriteAi: false` (the user chose
 * AI), an AI row for the same newest message is kept; rule rows and stale AI rows are replaced.
 */
export async function upsertRuleInsights(
  db: DbExecutor,
  rows: readonly RuleInsightWrite[],
  options: { overwriteAi: boolean },
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(threadInsights)
    .values(
      rows.map((row) => ({
        ...row,
        source: "rules" as const,
        aiProvider: null,
        model: RULES_MODEL,
        promptVersion: RULES_VERSION,
      })),
    )
    .onConflictDoUpdate({
      target: threadInsights.threadId,
      set: {
        category: sql`excluded.category`,
        urgency: sql`excluded.urgency`,
        importance: sql`excluded.importance`,
        needsReply: sql`excluded.needs_reply`,
        reasons: sql`excluded.reasons`,
        classifiedThroughMessageId: sql`excluded.classified_through_message_id`,
        source: sql`excluded.source`,
        aiProvider: sql`excluded.ai_provider`,
        model: sql`excluded.model`,
        promptVersion: sql`excluded.prompt_version`,
        updatedAt: new Date(),
      },
      ...(options.overwriteAi
        ? {}
        : {
            setWhere: sql`${threadInsights.source} = 'rules' or ${threadInsights.classifiedThroughMessageId} <> excluded.classified_through_message_id`,
          }),
    });
}

/**
 * Scores the user's candidate threads with `prioritizeByRules` and writes them (spec M8 §3.2).
 * `threadIds: null` scores the newest RULES_RECOMPUTE_LIMIT candidates. Returns the number of
 * candidates scored.
 */
export async function applyRuleInsights(
  db: DbExecutor,
  input: { userId: string; threadIds: readonly string[] | null; overwriteAi: boolean },
): Promise<number> {
  const limit = input.threadIds ? input.threadIds.length : RULES_RECOMPUTE_LIMIT;
  const candidates = await listRuleCandidates(db, input.userId, {
    threadIds: input.threadIds,
    limit,
  });
  if (candidates.length === 0) return 0;

  const byMailbox = new Map<string, RuleCandidate[]>();
  for (const candidate of candidates) {
    byMailbox.set(candidate.mailAccountId, [
      ...(byMailbox.get(candidate.mailAccountId) ?? []),
      candidate,
    ]);
  }
  const known = new Map<string, Set<string>>();
  for (const [mailAccountId, list] of byMailbox) {
    known.set(
      mailAccountId,
      await listKnownCorrespondents(
        db,
        mailAccountId,
        list.map((c) => c.from.address),
      ),
    );
  }

  const rows: RuleInsightWrite[] = candidates.map((c) => {
    const scores = prioritizeByRules({
      mailboxEmail: c.mailboxEmail,
      labels: c.labels,
      from: c.from,
      to: c.to,
      cc: c.cc,
      subject: c.subject,
      knownCorrespondent: known.get(c.mailAccountId)?.has(c.from.address.toLowerCase()) ?? false,
    });
    return {
      threadId: c.threadId,
      category: deriveCategory(scores),
      urgency: scores.urgency,
      importance: scores.importance,
      needsReply: scores.needsReply,
      reasons: scores.reasons,
      classifiedThroughMessageId: c.messageId,
    };
  });
  for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
    await upsertRuleInsights(db, rows.slice(i, i + WRITE_CHUNK), {
      overwriteAi: input.overwriteAi,
    });
  }
  return rows.length;
}

/**
 * Saves the user's choice. Switching to Rules re-scores the newest RULES_RECOMPUTE_LIMIT INBOX
 * threads in the same transaction, so the lists change on the next render. Switching to AI writes
 * no insight: the next scan reclassifies rule rows from the last 7 days.
 */
export async function switchPrioritization(
  db: Db,
  userId: string,
  value: Prioritization,
): Promise<number> {
  return db.transaction(async (tx) => {
    await setPrioritization(tx, userId, value);
    if (value !== "rules") return 0;
    return applyRuleInsights(tx, { userId, threadIds: null, overwriteAi: true });
  });
}
```

In `packages/db/src/index.ts` add `export * from "./queries/rules";` after `export * from "./queries/maintenance";`.

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @replywise/db test:int src/queries/rules.int.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the whole DB suite, typecheck, format, lint and commit**

Run: `pnpm --filter @replywise/db test:int && pnpm --filter @replywise/db typecheck && pnpm format && pnpm lint`
Expected: PASS / no errors.

```bash
git add packages/db/src/queries/rules.ts packages/db/src/queries/rules.int.test.ts packages/db/src/index.ts
git commit -m "feat(db): score inbox threads with rules and switch prioritization

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Rules during sync

**Files:**
- Modify: `packages/sync/src/persist.ts`
- Test: `packages/sync/src/sync-mailbox.int.test.ts`

**Interfaces:**
- Consumes: `applyRuleInsights(db, { userId, threadIds, overwriteAi })` (Task 3), `getPrioritization(db, userId)` (Task 2).
- Produces: `persistThreads` (same signature) writes rule insights for the threads it stored, inside the caller's transaction: `overwriteAi` is `true` when the user is on Rules and `false` on AI (a current AI insight is kept; a stale AI row or a rule row is replaced, and the AI scan lists it again).

**Decision ("whose newest message changed"):** `persistThreads` only receives threads that Gmail reported as changed (history) or that a backfill/import fetched, and the candidate query skips threads whose newest message is the user's (the existing `markThreadAnswered` path). Under Rules, re-scoring an unchanged newest message is cheap and also picks up label changes (a new star). Under AI, `upsertRuleInsights`' `setWhere` keeps any AI row whose `classified_through_message_id` is still the newest message: AI rows are replaced only when the newest message changed.

- [ ] **Step 1: Write the failing tests**

In `packages/sync/src/sync-mailbox.int.test.ts`, add `setPrioritization,` to the `@replywise/db` import (after `saveAiCredential,`), then append:
```ts
describe("rule-based priority during sync (spec M8 §3.2)", () => {
  async function idOf(providerThreadId: string): Promise<string> {
    const [row] = await db
      .select({ id: threads.id })
      .from(threads)
      .where(eq(threads.providerThreadId, providerThreadId));
    if (!row) throw new Error(`thread ${providerThreadId} not synced`);
    return row.id;
  }

  async function aiInsightFor(threadId: string, providerMessageId: string) {
    const [message] = await db
      .select()
      .from(messages)
      .where(eq(messages.providerMessageId, providerMessageId));
    if (!message) throw new Error("not synced");
    await upsertThreadInsight(db, {
      threadId,
      category: "low_priority",
      urgency: 1,
      importance: 1,
      needsReply: false,
      reasons: ["Newsletter."],
      classifiedThroughMessageId: message.id,
      aiProvider: "anthropic",
      model: "claude-haiku-5-5",
      promptVersion: "classify-v1",
    });
  }

  it("scores inbox threads with rules in the sync transaction and skips Other", async () => {
    const { base, mailAccountId } = await connectedGmail();
    const gmail = createFakeGmail({
      threads: {
        t1: [
          fakeMessage({ providerMessageId: "m1", providerThreadId: "t1", subject: "Prazo amanhã" }),
        ],
        t2: [
          fakeMessage({
            providerMessageId: "m2",
            providerThreadId: "t2",
            labelIds: ["CATEGORY_PROMOTIONS", "INBOX"],
          }),
        ],
      },
    });
    await syncMailbox(syncDeps(base, gmail), mailAccountId);
    expect(await getThreadInsight(db, await idOf("t1"))).toMatchObject({
      category: "urgent",
      needsReply: true,
      source: "rules",
    });
    expect(await getThreadInsight(db, await idOf("t2"))).toBeNull();
  });

  it("with AI chosen, keeps a current AI insight and re-scores once a new message arrives", async () => {
    const { base, userId, mailAccountId } = await connectedGmail();
    await setPrioritization(db, userId, "ai");
    const gmail = createFakeGmail({
      historyId: "100",
      threads: { t1: [fakeMessage({ providerMessageId: "m1", providerThreadId: "t1" })] },
    });
    const deps = syncDeps(base, gmail);
    await syncMailbox(deps, mailAccountId);
    const threadId = await idOf("t1");
    expect(await getThreadInsight(db, threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
    });
    await aiInsightFor(threadId, "m1");

    // A label change re-syncs the thread; the AI insight for the same newest message stays.
    const first = gmail.threads.t1?.[0];
    if (!first) throw new Error("fake thread missing");
    first.labelIds = ["INBOX", "STARRED"];
    gmail.history.push({
      changedThreadIds: ["t1"],
      deletedMessageIds: [],
      historyId: "110",
      nextPageToken: null,
    });
    await syncMailbox(deps, mailAccountId);
    expect(await getThreadInsight(db, threadId)).toMatchObject({
      source: "ai",
      category: "low_priority",
    });

    // A new inbound message makes the AI insight stale: rules take over until the next scan.
    gmail.threads.t1?.push(
      fakeMessage({
        providerMessageId: "m2",
        providerThreadId: "t1",
        sentAt: new Date("2026-11-16T00:00:00Z"),
      }),
    );
    gmail.history.push({
      changedThreadIds: ["t1"],
      deletedMessageIds: [],
      historyId: "120",
      nextPageToken: null,
    });
    await syncMailbox(deps, mailAccountId);
    expect(await getThreadInsight(db, threadId)).toMatchObject({
      source: "rules",
      category: "important",
      reasons: ["You starred it"],
    });
  });

  it("with Rules chosen, replaces an AI insight on the next sync of the thread", async () => {
    const { base, mailAccountId } = await connectedGmail();
    const gmail = createFakeGmail({
      historyId: "100",
      threads: { t1: [fakeMessage({ providerMessageId: "m1", providerThreadId: "t1" })] },
    });
    const deps = syncDeps(base, gmail);
    await syncMailbox(deps, mailAccountId);
    const threadId = await idOf("t1");
    await aiInsightFor(threadId, "m1");
    gmail.history.push({
      changedThreadIds: ["t1"],
      deletedMessageIds: [],
      historyId: "110",
      nextPageToken: null,
    });
    await syncMailbox(deps, mailAccountId);
    expect(await getThreadInsight(db, threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
    });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/sync test:int src/sync-mailbox.int.test.ts`
Expected: FAIL — the three new tests (`getThreadInsight` returns `null`, or the AI row stays, where a rule insight is expected).

- [ ] **Step 3: Run rules in `persistThreads`**

In `packages/sync/src/persist.ts`:
- add `applyRuleInsights,` (first) and `getPrioritization,` (after `getBodyCacheDays,`) to the `@replywise/db` import.
- before `for (const fetched of parsed) {` add:
```ts
  const storedThreadIds: string[] = [];
```
- after `const threadId = await upsertThread(tx, account.id, summarizeThread(thread));` add:
```ts
    storedThreadIds.push(threadId);
```
- after the loop, before the function's closing brace, add:
```ts
  // Rule-based priority (spec M8 §3.2): free and instant, in this transaction. Only INBOX threads
  // that are not Other and whose newest message is inbound are scored. With AI chosen, an AI
  // insight for the same newest message is kept; stale AI rows and rule rows are replaced.
  if (storedThreadIds.length > 0) {
    const prioritization = await getPrioritization(tx, account.userId);
    await applyRuleInsights(tx, {
      userId: account.userId,
      threadIds: storedThreadIds,
      overwriteAi: prioritization === "rules",
    });
  }
```
- replace the function's doc comment with:
```ts
/**
 * Writes parsed threads (inside the caller's transaction). Draft messages are dropped; threads
 * left without messages are deleted. Then scores the stored threads with rules (spec M8 §3.2).
 */
```

- [ ] **Step 4: Run the sync integration suite**

Run: `pnpm --filter @replywise/sync test:int`
Expected: PASS, including the existing "clears Needs Reply without an AI call once the user's reply is the newest message" (the reply is newest, so rules skip the thread and `markThreadAnswered` applies) and "keeps Needs Reply when the newest message is not the user's" (rules write the same Needs Reply category).

- [ ] **Step 5: Run the worker suite (its sync job persists threads), typecheck, format, lint and commit**

Run: `pnpm --filter @replywise/worker test:int && pnpm --filter @replywise/sync typecheck && pnpm format && pnpm lint`
Expected: PASS / no errors.

```bash
git add packages/sync/src/persist.ts packages/sync/src/sync-mailbox.int.test.ts
git commit -m "feat(sync): score synced inbox threads with rules, respecting AI insights

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Settings → AI → Priority, the key banner and the source marker

**Files:**
- Modify: `apps/web/src/app/(app)/settings/ai/actions.ts`, `apps/web/src/app/(app)/settings/ai/page.tsx`
- Test: `apps/web/src/app/(app)/settings/ai/actions.test.ts` (new)
- Modify: `apps/web/src/components/settings/ai-settings.tsx`, `apps/web/src/lib/ai-messages.ts`
- Modify: `apps/web/src/components/inbox/ai-status-banner.tsx`, `apps/web/src/components/thread/insight-panel.tsx`

**Interfaces:**
- Consumes: `switchPrioritization(db, userId, value)` (Task 3), `getPrioritization(db, userId)` (Task 2), `isPrioritization` (Task 1), `ThreadInsight.source` (Task 2).
- Produces: `setPrioritizationAction(formData: FormData): Promise<void>` (form field `prioritization`; redirects to `/settings/ai?saved=priority_rules|priority_ai` or `?error=invalid_priority`). Copy used by e2e (Task 10): heading "Priority", radios "Rules (free)" and "AI", button "Save priority", status "Priority set to Rules. Your inbox was re-sorted.", panel marker "Sorted by rules" / "Sorted by AI".

**Decision:** the inbox banner asking for an Anthropic key now shows only when the user chose AI. Under Rules (the default) no key is needed, so the old prompt would be wrong.

- [ ] **Step 1: Write the failing action tests**

Create `apps/web/src/app/(app)/settings/ai/actions.test.ts`:
```ts
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { switchPrioritization, redirect } = vi.hoisted(() => ({
  switchPrioritization: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/ai", () => ({ getAiProvider: vi.fn() }));
vi.mock("@/lib/ai-settings", () => ({ saveAnthropicKey: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ getEncryptor: vi.fn() }));
vi.mock("@/lib/mailbox", () => ({ requestContext: () => ({ ip: null, userAgent: null }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@replywise/db", () => ({
  deleteAiCredential: vi.fn(),
  insertAuditLog: vi.fn(),
  saveAiCredential: vi.fn(),
  setClassificationModel: vi.fn(),
  setWritingPreferences: vi.fn(),
  switchPrioritization,
}));

import { setPrioritizationAction } from "./actions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  switchPrioritization.mockResolvedValue(0);
});

describe("setPrioritizationAction", () => {
  it("switches to rules and says the inbox was re-sorted", async () => {
    switchPrioritization.mockResolvedValue(12);
    await expect(setPrioritizationAction(form({ prioritization: "rules" }))).rejects.toThrow(
      "NEXT_REDIRECT /settings/ai?saved=priority_rules",
    );
    expect(switchPrioritization).toHaveBeenCalledWith({}, "user-1", "rules");
  });

  it("switches to ai", async () => {
    await expect(setPrioritizationAction(form({ prioritization: "ai" }))).rejects.toThrow(
      "NEXT_REDIRECT /settings/ai?saved=priority_ai",
    );
    expect(switchPrioritization).toHaveBeenCalledWith({}, "user-1", "ai");
  });

  it("rejects anything else without saving", async () => {
    for (const value of ["", "AI", "both"]) {
      await expect(setPrioritizationAction(form({ prioritization: value }))).rejects.toThrow(
        "NEXT_REDIRECT /settings/ai?error=invalid_priority",
      );
    }
    expect(switchPrioritization).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/web test "src/app/(app)/settings/ai/actions.test.ts"`
Expected: FAIL — `setPrioritizationAction is not a function`.

- [ ] **Step 3: Implement the action and messages**

In `apps/web/src/app/(app)/settings/ai/actions.ts`:
- change the core import to `import { isAiModel, isClassificationModel, isPrioritization, REPLY_TONES, type ReplyTone } from "@replywise/core";`
- add `switchPrioritization,` to the `@replywise/db` import (after `setWritingPreferences,`).
- append:
```ts
/**
 * Inbox priority (spec M8 §3.3). Switching to Rules re-scores the inbox in this request; switching
 * to AI lets the next classification scan take over (with a valid key).
 */
export async function setPrioritizationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const value = String(formData.get("prioritization") ?? "");
  if (!isPrioritization(value)) redirect(`${AI_PATH}?error=invalid_priority`);
  await switchPrioritization(getDb(), user.id, value);
  redirect(`${AI_PATH}?saved=priority_${value}`);
}
```

In `apps/web/src/lib/ai-messages.ts`, add to `AI_ERROR_MESSAGES`:
```ts
  invalid_priority: "Choose Rules or AI.",
```
and to `AI_SUCCESS_MESSAGES`:
```ts
  priority_rules: "Priority set to Rules. Your inbox was re-sorted.",
  priority_ai:
    "Priority set to AI. With a valid key, mail from the last 7 days is classified over the next few minutes.",
```

- [ ] **Step 4: Run the action tests**

Run: `pnpm --filter @replywise/web test "src/app/(app)/settings/ai/actions.test.ts"`
Expected: PASS.

- [ ] **Step 5: Add the Priority section, the banner rule and the marker**

In `apps/web/src/components/settings/ai-settings.tsx`:
- change the `@replywise/db` import to `import { getAiCredentialSummary, getClassificationModel, getPrioritization, summarizeAiUsage } from "@replywise/db";` and add `setPrioritizationAction,` to the actions import (after `setClassificationModelAction,`).
- add above `const THIRTY_DAYS_MS`:
```ts
const PRIORITY_OPTIONS = [
  {
    value: "rules",
    label: "Rules (free)",
    description:
      "Sorted instantly from Gmail's labels, who wrote and whether the mail was sent to you. No AI calls.",
  },
  {
    value: "ai",
    label: "AI",
    description:
      "Your Anthropic key classifies new inbox mail from the last 7 days. Anthropic bills your key.",
  },
] as const;
```
- replace the `Promise.all` with:
```ts
  const [credential, model, usage, prioritization] = await Promise.all([
    getAiCredentialSummary(db, user.id),
    getClassificationModel(db, user.id),
    summarizeAiUsage(db, user.id, new Date(Date.now() - THIRTY_DAYS_MS)),
    getPrioritization(db, user.id),
  ]);
```
- make this the first child of `<div className="mt-8 flex flex-col gap-8">`:
```tsx
      <section aria-labelledby="ai-priority-heading" className="flex flex-col gap-3">
        <h2 id="ai-priority-heading" className="text-sm font-medium">
          Priority
        </h2>
        <form action={setPrioritizationAction} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Priority</legend>
            {PRIORITY_OPTIONS.map((option) => (
              <label key={option.value} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="prioritization"
                  value={option.value}
                  defaultChecked={option.value === prioritization}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">{option.label}</span>
                  <span className="block text-muted-foreground">{option.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <Button type="submit" variant="outline" size="sm">
              Save priority
            </Button>
          </div>
        </form>
      </section>
```
- change the key section's opening tag `<section aria-labelledby="ai-key-heading" className="flex flex-col gap-3">` to `<section aria-labelledby="ai-key-heading" className="flex flex-col gap-3 border-t border-border pt-6">`.

In `apps/web/src/app/(app)/settings/ai/page.tsx`, replace the description paragraph's text ("Replywise classifies your mail with your own Anthropic key. It never sends email without your confirmation.") with:
```tsx
        Replywise sorts your inbox with free rules by default, or with your own Anthropic key if you
        choose AI. It never sends email without your confirmation.
```

Replace `apps/web/src/components/inbox/ai-status-banner.tsx` with:
```tsx
import { getAiCredentialSummary, getPrioritization } from "@replywise/db";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

/** Reads the session and DB; render inside <Suspense>. Only users who chose AI need a key. */
export async function AiStatusBanner() {
  const user = await requireUser();
  const db = getDb();
  const [prioritization, credential] = await Promise.all([
    getPrioritization(db, user.id),
    getAiCredentialSummary(db, user.id),
  ]);
  if (prioritization !== "ai" || credential?.status === "valid") return null;
  const rejected = credential?.status === "invalid";
  return (
    <p
      role="status"
      className="mx-4 mt-4 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm sm:mx-6"
    >
      {rejected
        ? "Anthropic rejected your API key, so classification is paused. "
        : "Add your Anthropic API key to sort mail into Urgent, Important, Needs Reply, Informational and Low Priority. "}
      <Link href="/settings/ai" className="font-medium underline underline-offset-4">
        {rejected ? "Update key" : "Add key"}
      </Link>
    </p>
  );
}
```

In `apps/web/src/components/thread/insight-panel.tsx`, add as the last child of `<div className="flex flex-wrap items-center gap-2 text-sm">`:
```tsx
        <span className="ml-auto text-xs text-muted-foreground">
          {insight.source === "rules" ? "Sorted by rules" : "Sorted by AI"}
        </span>
```

- [ ] **Step 6: Run the web unit tests and typecheck**

Run: `pnpm --filter @replywise/web test && pnpm --filter @replywise/web typecheck`
Expected: PASS / no errors.

- [ ] **Step 7: Format, lint and commit**

Run: `pnpm format && pnpm lint`
Expected: no errors.

```bash
git add "apps/web/src/app/(app)/settings/ai" apps/web/src/components/settings/ai-settings.tsx apps/web/src/lib/ai-messages.ts apps/web/src/components/inbox/ai-status-banner.tsx apps/web/src/components/thread/insight-panel.tsx
git commit -m "feat(web): choose Rules or AI priority in Settings; key banner only for AI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The `gmail.modify` scope and the Gmail trash client

**Files:**
- Modify: `packages/core/src/mail.ts`
- Test: `packages/core/src/mail.test.ts`
- Modify: `packages/mail/src/gmail.ts`
- Test: `packages/mail/src/gmail.test.ts`
- Create: `packages/mail/src/gmail-modify.ts`
- Test: `packages/mail/src/gmail-modify.test.ts`
- Modify: `packages/mail/src/index.ts`

**Interfaces:**
- Consumes: `requestJson`, `ProviderHttpError` (`packages/mail/src/http.ts`), `missingScopes` (`packages/mail/src/scopes.ts`).
- Produces:
  - `@replywise/core`: `GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify"`, `TRASH_MAX_THREADS = 50`, `canTrashMailbox(mailbox: { provider: MailProviderId; grantedScopes: readonly string[] }): boolean`.
  - `@replywise/mail`: `GMAIL_SCOPES` ends with `GMAIL_MODIFY_SCOPE` (so `completeConnect`'s `missingScopes(grant.grantedScopes, provider.requiredScopes)` refuses new grants without it; stored mailboxes are never re-checked and stay `active`).
  - `@replywise/mail`: `interface GmailModifyApi { trashThread(threadId: string): Promise<void>; untrashThread(threadId: string): Promise<void> }`, `type GmailModifyFactory = (accessToken: string) => GmailModifyApi`, `interface GmailModifyOptions { baseUrl?: string; fetch?: FetchLike }`, `createGmailModifyApi(accessToken: string, options?: GmailModifyOptions): GmailModifyApi`. Failures throw `ProviderHttpError` with the URL path only (`rateLimited` set for 429 / quota 403).

- [ ] **Step 1: Write the failing tests**

In `packages/core/src/mail.test.ts`, change the import to `import { canTrashMailbox, GMAIL_MODIFY_SCOPE, isMailProviderId, pickReplyTarget, replySubject } from "./mail";` and append:
```ts
describe("canTrashMailbox", () => {
  it("needs a Gmail mailbox whose stored grant includes gmail.modify", () => {
    expect(canTrashMailbox({ provider: "gmail", grantedScopes: [GMAIL_MODIFY_SCOPE] })).toBe(true);
    expect(
      canTrashMailbox({
        provider: "gmail",
        grantedScopes: [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.compose",
        ],
      }),
    ).toBe(false);
    expect(canTrashMailbox({ provider: "outlook", grantedScopes: [GMAIL_MODIFY_SCOPE] })).toBe(
      false,
    );
  });
});
```

In `packages/mail/src/gmail.test.ts`, add `import { GMAIL_MODIFY_SCOPE } from "@replywise/core";` (first import) and `import { missingScopes } from "./scopes";` (after the `./http` import), and append:
```ts
describe("Gmail scopes (spec M8 §2.1)", () => {
  it("requests gmail.modify and refuses a new grant without it", () => {
    const provider = createGmailOAuth({ clientId: "id", clientSecret: "secret" });
    expect(GMAIL_SCOPES).toContain(GMAIL_MODIFY_SCOPE);
    expect(provider.requiredScopes).toContain(GMAIL_MODIFY_SCOPE);
    expect(
      missingScopes(
        [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.compose",
        ],
        provider.requiredScopes,
      ),
    ).toEqual([GMAIL_MODIFY_SCOPE]);
  });
});
```

Create `packages/mail/src/gmail-modify.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { createGmailModifyApi } from "./gmail-modify";
import { ProviderHttpError } from "./http";
import type { FetchLike } from "./types";

function fakeFetch(status: number, body: unknown = { id: "t1" }) {
  const calls: Array<{ method: string | undefined; url: string; auth: string | undefined }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      method: init?.method,
      url: String(url),
      auth: (init?.headers as Record<string, string> | undefined)?.authorization,
    });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetchImpl };
}

describe("createGmailModifyApi", () => {
  it("moves a thread to Trash and back with POST", async () => {
    const { calls, fetchImpl } = fakeFetch(200);
    const api = createGmailModifyApi("tok", { fetch: fetchImpl });
    await expect(api.trashThread("t/1")).resolves.toBeUndefined();
    await expect(api.untrashThread("t1")).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t%2F1/trash",
        auth: "Bearer tok",
      },
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t1/untrash",
        auth: "Bearer tok",
      },
    ]);
  });

  it("uses the e2e origin override", async () => {
    const { calls, fetchImpl } = fakeFetch(200);
    await createGmailModifyApi("tok", {
      fetch: fetchImpl,
      baseUrl: "http://127.0.0.1:4010/",
    }).trashThread("t1");
    expect(calls[0]?.url).toBe("http://127.0.0.1:4010/gmail/v1/users/me/threads/t1/trash");
  });

  it("throws ProviderHttpError with the path only and flags rate limits", async () => {
    const failing = createGmailModifyApi("tok", {
      fetch: fakeFetch(500, { error: { message: "secret subject" } }).fetchImpl,
    });
    const error = await failing.trashThread("t1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect((error as ProviderHttpError).endpoint).toBe("/gmail/v1/users/me/threads/t1/trash");
    expect((error as ProviderHttpError).message).not.toContain("secret");
    const limited = createGmailModifyApi("tok", { fetch: fakeFetch(429).fetchImpl });
    expect(await limited.untrashThread("t1").catch((e: unknown) => e)).toMatchObject({
      status: 429,
      rateLimited: true,
    });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/core test src/mail.test.ts; pnpm --filter @replywise/mail test src/gmail.test.ts src/gmail-modify.test.ts`
Expected: FAIL — `canTrashMailbox`/`GMAIL_MODIFY_SCOPE` are not exported; `Failed to resolve import "./gmail-modify"`.

- [ ] **Step 3: Implement**

In `packages/core/src/mail.ts`, append:
```ts
/** Gmail scope that allows moving threads to and from Trash (spec M8 §2.1). */
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

/** Most threads one trash or untrash request may move (spec M8 §2.3). */
export const TRASH_MAX_THREADS = 50;

/**
 * Trash works for Gmail mailboxes whose stored grant includes gmail.modify. Mailboxes connected
 * before M8 lack it and stay active; they need one reconnect (spec M8 §2.1).
 */
export function canTrashMailbox(mailbox: {
  provider: MailProviderId;
  grantedScopes: readonly string[];
}): boolean {
  return mailbox.provider === "gmail" && mailbox.grantedScopes.includes(GMAIL_MODIFY_SCOPE);
}
```

In `packages/mail/src/gmail.ts`, add `import { GMAIL_MODIFY_SCOPE } from "@replywise/core";` as the first import and replace `GMAIL_SCOPES` with:
```ts
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  // Trash and Undo only (spec M8 §2.1); nothing is ever deleted permanently.
  GMAIL_MODIFY_SCOPE,
] as const;
```

Create `packages/mail/src/gmail-modify.ts`:
```ts
import { requestJson } from "./http";
import type { FetchLike } from "./types";

const GMAIL_ORIGIN = "https://gmail.googleapis.com";

/**
 * Moves Gmail threads to and from Trash (gmail.modify, spec M8 §2.2). Deliberately has no
 * delivery, label-editing or permanent-delete capability: Trash stays recoverable for 30 days.
 */
export interface GmailModifyApi {
  trashThread(threadId: string): Promise<void>;
  untrashThread(threadId: string): Promise<void>;
}

export type GmailModifyFactory = (accessToken: string) => GmailModifyApi;

export interface GmailModifyOptions {
  /** Origin override (no path), e.g. a local fake for e2e. Defaults to Google. */
  baseUrl?: string;
  fetch?: FetchLike;
}

export function createGmailModifyApi(
  accessToken: string,
  options: GmailModifyOptions = {},
): GmailModifyApi {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const base = `${(options.baseUrl ?? GMAIL_ORIGIN).replace(/\/+$/, "")}/gmail/v1/users/me/threads`;
  async function post(threadId: string, action: "trash" | "untrash"): Promise<void> {
    // The response is the thread resource; only success matters. Errors carry the path only.
    await requestJson(
      fetchImpl,
      "POST",
      `${base}/${encodeURIComponent(threadId)}/${action}`,
      accessToken,
      {},
    );
  }
  return {
    trashThread: (threadId) => post(threadId, "trash"),
    untrashThread: (threadId) => post(threadId, "untrash"),
  };
}
```

In `packages/mail/src/index.ts`, add `export * from "./gmail-modify";` after `export * from "./gmail-drafts";`.

- [ ] **Step 4: Run the core and mail tests, including the no-send guard**

Run: `pnpm --filter @replywise/core test && pnpm --filter @replywise/mail test`
Expected: PASS, including every `no-send guard` test (the new URLs end in `/trash` and `/untrash`).

- [ ] **Step 5: Run the mailbox connect tests, typecheck, format, lint and commit**

Run: `pnpm --filter @replywise/mailbox test:int && pnpm typecheck && pnpm format && pnpm lint`
Expected: PASS / no errors (the mailbox tests use their fake provider's own scopes).

```bash
git add packages/core/src/mail.ts packages/core/src/mail.test.ts packages/mail/src/gmail.ts packages/mail/src/gmail.test.ts packages/mail/src/gmail-modify.ts packages/mail/src/gmail-modify.test.ts packages/mail/src/index.ts
git commit -m "feat(mail): request gmail.modify and add the Gmail trash/untrash client

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Trash backend — ownership query, local labels and `moveThreads`

**Files:**
- Create: `packages/db/src/queries/trash.ts`
- Test: `packages/db/src/queries/trash.int.test.ts`
- Modify: `packages/db/src/queries/threads.ts`, `packages/db/src/queries/search.ts`, `packages/db/src/queries/audit.ts`, `packages/db/src/index.ts`
- Create: `packages/sync/src/trash.ts`
- Test: `packages/sync/src/trash.int.test.ts`
- Modify: `packages/sync/src/index.ts`

**Interfaces:**
- Consumes: `GMAIL_MODIFY_SCOPE`, `TRASH_MAX_THREADS` (Task 6); `GmailModifyFactory`, `ProviderHttpError` (`@replywise/mail`); `getValidAccessToken`, `ReauthRequiredError`, `MailboxNotReadyError`, `MailboxDeps` (`@replywise/mailbox`); `mapWithConcurrency` (`packages/sync/src/concurrency.ts`).
- Produces:
  - `@replywise/db`: `interface TrashTarget { id: string; providerThreadId: string; mailAccountId: string; provider: MailProviderId; canModify: boolean; sendInProgress: boolean }`; `listTrashTargets(db: DbExecutor, userId: string, threadIds: readonly string[]): Promise<TrashTarget[]>` (ids must be UUIDs; other users' threads are absent); `setThreadsTrashed(db: DbExecutor, userId: string, threadIds: readonly string[], trashed: boolean): Promise<number>`; `notTrashedSql(labels: AnyColumn | SQL): SQL`.
  - Lists: the inbox/AI tabs/Other/nav counts (via `inInbox`), Sent and local search all exclude threads labelled `TRASH`.
  - `AuditAction` gains `"threads.trashed"` and `"threads.untrashed"`.
  - `@replywise/sync`: `TRASH_CONCURRENCY = 5`, `type TrashFailureCode = "not_allowed" | "send_in_progress" | "needs_reauth" | "rate_limited" | "gmail_error"`, `interface TrashFailure { id: string; code: TrashFailureCode }`, `interface TrashOutcome { done: string[]; failed: TrashFailure[]; mailAccountIds: string[] }`, `type TrashDirection = "trash" | "untrash"`, `interface TrashDeps extends MailboxDeps { gmailModify: GmailModifyFactory }`, `moveThreads(deps: TrashDeps, input: { userId: string; threadIds: readonly string[]; direction: TrashDirection }): Promise<TrashOutcome>`.

**Decision (untrash, local labels):** the spec says untrash restores `INBOX`. A thread with only the user's own messages (Sent-only) was never in the inbox, so `setThreadsTrashed(…, false)` restores `INBOX` only when the thread has a message the user did not send. The next sync reconciles either way.

- [ ] **Step 1: Write the failing DB tests**

Create `packages/db/src/queries/trash.int.test.ts`:
```ts
import { GMAIL_MODIFY_SCOPE } from "@replywise/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { replyDrafts } from "../schema/ai";
import { threads } from "../schema/mail";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "../testing";
import { searchThreads } from "./search";
import { listInboxThreads, listSentThreads } from "./threads";
import { listTrashTargets, setThreadsTrashed } from "./trash";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

async function seed() {
  const alice = await insertUser(db);
  const bob = await insertUser(db);
  const box = await insertMailAccount(db, alice.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
  const oldBox = await insertMailAccount(db, alice.id, { grantedScopes: [] });
  const bobBox = await insertMailAccount(db, bob.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
  const inbox = await insertThread(db, box.id, {
    subject: "Quarterly report",
    providerLabels: ["INBOX", "UNREAD"],
  });
  await insertMessage(db, inbox.id, box.id);
  const sentOnly = await insertThread(db, box.id, {
    subject: "Quarterly report draft",
    providerLabels: ["SENT"],
  });
  await insertMessage(db, sentOnly.id, box.id, { isFromUser: true });
  const legacy = await insertThread(db, oldBox.id, { providerLabels: ["INBOX"] });
  const bobs = await insertThread(db, bobBox.id, { providerLabels: ["INBOX"] });
  return { alice, bob, box, inbox, sentOnly, legacy, bobs };
}

const labelsOf = async (id: string) =>
  (await db.select({ labels: threads.providerLabels }).from(threads).where(eq(threads.id, id)))[0]
    ?.labels;

describe("listTrashTargets", () => {
  it("returns only the user's threads, with the scope and running-send flags", async () => {
    const s = await seed();
    const targets = await listTrashTargets(db, s.alice.id, [s.inbox.id, s.legacy.id, s.bobs.id]);
    expect(targets.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [
        {
          id: s.inbox.id,
          providerThreadId: s.inbox.providerThreadId,
          mailAccountId: s.box.id,
          provider: "gmail",
          canModify: true,
          sendInProgress: false,
        },
        {
          id: s.legacy.id,
          providerThreadId: s.legacy.providerThreadId,
          mailAccountId: s.legacy.mailAccountId,
          provider: "gmail",
          canModify: false,
          sendInProgress: false,
        },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await listTrashTargets(db, s.alice.id, [])).toEqual([]);

    for (const status of ["scheduled", "sending"] as const) {
      await db.delete(replyDrafts);
      await db.insert(replyDrafts).values({
        threadId: s.inbox.id,
        userId: s.alice.id,
        tone: "professional",
        bodyCiphertext: Buffer.from("ct"),
        status,
        aiProvider: "anthropic",
        model: "claude-opus-5-5",
      });
      const [target] = await listTrashTargets(db, s.alice.id, [s.inbox.id]);
      expect(target?.sendInProgress, status).toBe(true);
    }
  });
});

describe("setThreadsTrashed", () => {
  it("adds TRASH and removes INBOX, then restores INBOX only for threads with inbound mail", async () => {
    const s = await seed();
    expect(await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id, s.bobs.id], true)).toBe(
      2,
    );
    expect(await labelsOf(s.inbox.id)).toEqual(["TRASH", "UNREAD"]);
    expect(await labelsOf(s.sentOnly.id)).toEqual(["SENT", "TRASH"]);
    expect(await labelsOf(s.bobs.id)).toEqual(["INBOX"]);

    expect(await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id], false)).toBe(2);
    expect(await labelsOf(s.inbox.id)).toEqual(["INBOX", "UNREAD"]);
    expect(await labelsOf(s.sentOnly.id)).toEqual(["SENT"]);
    expect(await setThreadsTrashed(db, s.alice.id, [], true)).toBe(0);
  });

  it("drops trashed threads from every list and from local search", async () => {
    const s = await seed();
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).toContain(s.inbox.id);
    expect((await listSentThreads(db, s.alice.id)).map((t) => t.id)).toContain(s.sentOnly.id);
    expect(await searchThreads(db, s.alice.id, "quarterly")).toHaveLength(2);

    await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id], true);
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).not.toContain(s.inbox.id);
    expect(await listSentThreads(db, s.alice.id)).toEqual([]);
    expect(await searchThreads(db, s.alice.id, "quarterly")).toEqual([]);

    // A sync may store Gmail's labels with TRASH next to INBOX: still not in the inbox.
    await db
      .update(threads)
      .set({ providerLabels: ["INBOX", "TRASH"] })
      .where(eq(threads.id, s.inbox.id));
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).not.toContain(s.inbox.id);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/db test:int src/queries/trash.int.test.ts`
Expected: FAIL — `Failed to resolve import "./trash"`.

- [ ] **Step 3: Implement the DB side**

Create `packages/db/src/queries/trash.ts`:
```ts
import { GMAIL_MODIFY_SCOPE, type MailProviderId } from "@replywise/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "../client";
import { replyDrafts } from "../schema/ai";
import { mailAccounts, messages, threads } from "../schema/mail";

export interface TrashTarget {
  id: string;
  providerThreadId: string;
  mailAccountId: string;
  provider: MailProviderId;
  /** The mailbox's stored grant includes gmail.modify (spec M8 §2.1). */
  canModify: boolean;
  /** A reply draft of the thread is scheduled or sending (spec M8 §2.3). */
  sendInProgress: boolean;
}

/**
 * The user's threads among `threadIds` (UUIDs), joined to their mailbox in one query. Threads of
 * other users are simply absent, so callers report them as not allowed.
 */
export async function listTrashTargets(
  db: DbExecutor,
  userId: string,
  threadIds: readonly string[],
): Promise<TrashTarget[]> {
  if (threadIds.length === 0) return [];
  return db
    .select({
      id: threads.id,
      providerThreadId: threads.providerThreadId,
      mailAccountId: threads.mailAccountId,
      provider: mailAccounts.provider,
      canModify: sql<boolean>`${GMAIL_MODIFY_SCOPE} = any(${mailAccounts.grantedScopes})`,
      sendInProgress: sql<boolean>`exists (
        select 1 from ${replyDrafts} d
        where d.thread_id = ${threads.id} and d.status in ('scheduled', 'sending')
      )`,
    })
    .from(threads)
    .innerJoin(mailAccounts, eq(threads.mailAccountId, mailAccounts.id))
    .where(and(eq(mailAccounts.userId, userId), inArray(threads.id, [...threadIds])));
}

/**
 * Mirrors a successful Gmail trash/untrash locally, in the same request (spec M8 §2.3), so the
 * thread leaves (or rejoins) the lists at once; the next sync reconciles. Trash adds TRASH and
 * removes INBOX. Untrash removes TRASH and restores INBOX only when the thread has a message the
 * user did not send (a Sent-only thread never was in the inbox). Labels stay sorted, as
 * `summarizeThread` writes them. Only the user's threads change.
 */
export async function setThreadsTrashed(
  db: DbExecutor,
  userId: string,
  threadIds: readonly string[],
  trashed: boolean,
): Promise<number> {
  if (threadIds.length === 0) return 0;
  const labels = trashed
    ? sql`array(
        select distinct l
        from unnest(array_append(array_remove(${threads.providerLabels}, 'INBOX'), 'TRASH')) as l
        order by l
      )`
    : sql`array(
        select distinct l
        from unnest(
          array_remove(${threads.providerLabels}, 'TRASH') ||
          case when exists (
            select 1 from ${messages} im
            where im.thread_id = ${threads.id} and im.is_from_user = false
          ) then array['INBOX']::text[] else array[]::text[] end
        ) as l
        order by l
      )`;
  const rows = await db
    .update(threads)
    .set({ providerLabels: labels, updatedAt: new Date() })
    .where(
      and(
        inArray(threads.id, [...threadIds]),
        inArray(
          threads.mailAccountId,
          db.select({ id: mailAccounts.id }).from(mailAccounts).where(eq(mailAccounts.userId, userId)),
        ),
      ),
    )
    .returning({ id: threads.id });
  return rows.length;
}
```

In `packages/db/src/queries/threads.ts`:
- add after `otherThreadSql`:
```ts
/** Gmail's Trash label: trashed threads leave every list (spec M8 §2.3). */
export function notTrashedSql(labels: AnyColumn | SQL): SQL {
  return sql`not (${labels} @> array['TRASH']::text[])`;
}
```
- replace `const inInbox = () => arrayContains(threads.providerLabels, ["INBOX"]);` with:
```ts
const inInbox = () =>
  sql`(${arrayContains(threads.providerLabels, ["INBOX"])} and ${notTrashedSql(threads.providerLabels)})`;
```
- in `listSentThreads`, replace `[arrayContains(threads.providerLabels, ["SENT"])],` with:
```ts
    [arrayContains(threads.providerLabels, ["SENT"]), notTrashedSql(threads.providerLabels)],
```

In `packages/db/src/queries/search.ts`:
- change the `./threads` import to `import { type InboxThread, notTrashedSql, otherThreadSql, threadListColumns } from "./threads";`
- in `searchThreads`' `where(and(…))`, add `notTrashedSql(threads.providerLabels),` after `eq(mailAccounts.userId, userId),`.

In `packages/db/src/queries/audit.ts`, add to `AuditAction` after `| "draft.send_failed"`:
```ts
  | "threads.trashed"
  | "threads.untrashed"
```

In `packages/db/src/index.ts`, add `export * from "./queries/trash";` after `export * from "./queries/threads";`.

- [ ] **Step 4: Run the DB suite**

Run: `pnpm --filter @replywise/db test:int`
Expected: PASS (the existing threads/search tests use threads without `TRASH`).

- [ ] **Step 5: Write the failing `moveThreads` tests**

Create `packages/sync/src/trash.int.test.ts`:
```ts
import { GMAIL_MODIFY_SCOPE } from "@replywise/core";
import { type Db, mailAccounts, replyDrafts, threads } from "@replywise/db";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "@replywise/db/testing";
import { type GmailModifyApi, ProviderHttpError } from "@replywise/mail";
import { completeConnect, startConnect } from "@replywise/mailbox";
import {
  createFakeProvider,
  FAKE_REQUIRED_SCOPES,
  testEncryptor,
} from "@replywise/mailbox/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { moveThreads, type TrashDeps } from "./trash";

const T0 = new Date("2026-12-01T12:00:00Z");
let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

function fakeModify(failures: Record<string, Error> = {}) {
  const calls: string[] = [];
  const factory = (_token: string): GmailModifyApi => ({
    async trashThread(id) {
      calls.push(`trash:${id}`);
      const failure = failures[id];
      if (failure) throw failure;
    },
    async untrashThread(id) {
      calls.push(`untrash:${id}`);
      const failure = failures[id];
      if (failure) throw failure;
    },
  });
  return { factory, calls };
}

async function connected(grantedScopes = [...FAKE_REQUIRED_SCOPES, GMAIL_MODIFY_SCOPE]) {
  const provider = createFakeProvider("gmail", { email: "me@gmail.com", grantedScopes });
  const base = {
    db,
    encryptor: testEncryptor(),
    providers: { gmail: provider.provider },
    now: () => T0,
  };
  const user = await insertUser(db);
  const url = await startConnect(base, { userId: user.id, provider: "gmail", redirectUri: "http://cb" });
  const state = new URL(url).searchParams.get("state") ?? "";
  const { mailAccountId } = await completeConnect(base, {
    userId: user.id,
    provider: "gmail",
    code: "c",
    state,
    redirectUri: "http://cb",
  });
  return { base, userId: user.id, mailAccountId };
}

async function thread(
  mailAccountId: string,
  providerThreadId: string,
  labels: string[] = ["INBOX"],
  fromUser = false,
) {
  const t = await insertThread(db, mailAccountId, { providerThreadId, providerLabels: labels });
  await insertMessage(db, t.id, mailAccountId, { isFromUser: fromUser });
  return t.id;
}

const labelsOf = async (id: string) =>
  (await db.select({ labels: threads.providerLabels }).from(threads).where(eq(threads.id, id)))[0]
    ?.labels;

describe("moveThreads", () => {
  it("moves the user's threads to Trash in Gmail and relabels them locally", async () => {
    const { base, userId, mailAccountId } = await connected();
    const a = await thread(mailAccountId, "g1");
    const b = await thread(mailAccountId, "g2", ["INBOX", "UNREAD"]);
    const gmail = fakeModify();
    const deps: TrashDeps = { ...base, gmailModify: gmail.factory };

    const outcome = await moveThreads(deps, { userId, threadIds: [a, b, a], direction: "trash" });

    expect(outcome).toEqual({ done: [a, b], failed: [], mailAccountIds: [mailAccountId] });
    expect(gmail.calls.sort()).toEqual(["trash:g1", "trash:g2"]);
    expect(await labelsOf(a)).toEqual(["TRASH"]);
    expect(await labelsOf(b)).toEqual(["TRASH", "UNREAD"]);
  });

  it("refuses other users' threads and mailboxes without gmail.modify, without calling Gmail", async () => {
    const { base, userId } = await connected();
    const legacyBox = await insertMailAccount(db, userId, { grantedScopes: FAKE_REQUIRED_SCOPES });
    const legacy = await thread(legacyBox.id, "old1");
    const bob = await insertUser(db);
    const bobBox = await insertMailAccount(db, bob.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
    const bobs = await thread(bobBox.id, "b1");
    const missing = "99999999-9999-4999-8999-999999999999";
    const gmail = fakeModify();

    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [legacy, bobs, missing], direction: "trash" },
    );

    expect(outcome).toEqual({
      done: [],
      failed: [
        { id: legacy, code: "not_allowed" },
        { id: bobs, code: "not_allowed" },
        { id: missing, code: "not_allowed" },
      ],
      mailAccountIds: [],
    });
    expect(gmail.calls).toEqual([]);
    expect(await labelsOf(bobs)).toEqual(["INBOX"]);
  });

  it("refuses to trash a thread whose reply is scheduled or sending", async () => {
    const { base, userId, mailAccountId } = await connected();
    const t = await thread(mailAccountId, "g1");
    await db.insert(replyDrafts).values({
      threadId: t,
      userId,
      tone: "professional",
      bodyCiphertext: Buffer.from("ct"),
      status: "scheduled",
      aiProvider: "anthropic",
      model: "claude-opus-5-5",
    });
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [t], direction: "trash" },
    );
    expect(outcome.failed).toEqual([{ id: t, code: "send_in_progress" }]);
    expect(gmail.calls).toEqual([]);
    expect(await labelsOf(t)).toEqual(["INBOX"]);
  });

  it("maps Gmail failures to fixed codes and relabels only the threads Gmail moved", async () => {
    const { base, userId, mailAccountId } = await connected();
    const ok = await thread(mailAccountId, "g1");
    const limited = await thread(mailAccountId, "g2");
    const broken = await thread(mailAccountId, "g3");
    const revoked = await thread(mailAccountId, "g4");
    const gmail = fakeModify({
      g2: new ProviderHttpError(429, "/gmail/v1/users/me/threads/g2/trash", true),
      g3: new ProviderHttpError(500, "/gmail/v1/users/me/threads/g3/trash"),
      g4: new ProviderHttpError(401, "/gmail/v1/users/me/threads/g4/trash"),
    });
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [ok, limited, broken, revoked], direction: "trash" },
    );
    expect(outcome.done).toEqual([ok]);
    expect(outcome.failed).toEqual([
      { id: limited, code: "rate_limited" },
      { id: broken, code: "gmail_error" },
      { id: revoked, code: "needs_reauth" },
    ]);
    expect(await labelsOf(ok)).toEqual(["TRASH"]);
    expect(await labelsOf(limited)).toEqual(["INBOX"]);
  });

  it("asks for reconnection when the mailbox needs it, without calling Gmail", async () => {
    const { base, userId, mailAccountId } = await connected();
    const t = await thread(mailAccountId, "g1");
    await db
      .update(mailAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(mailAccounts.id, mailAccountId));
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [t], direction: "trash" },
    );
    expect(outcome.failed).toEqual([{ id: t, code: "needs_reauth" }]);
    expect(gmail.calls).toEqual([]);
  });

  it("untrashes: removes TRASH and restores INBOX only for threads with inbound mail", async () => {
    const { base, userId, mailAccountId } = await connected();
    const inbound = await thread(mailAccountId, "g1", ["TRASH", "UNREAD"]);
    const sentOnly = await thread(mailAccountId, "g2", ["SENT", "TRASH"], true);
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [inbound, sentOnly], direction: "untrash" },
    );
    expect(outcome.done).toEqual([inbound, sentOnly]);
    expect(gmail.calls.sort()).toEqual(["untrash:g1", "untrash:g2"]);
    expect(await labelsOf(inbound)).toEqual(["INBOX", "UNREAD"]);
    expect(await labelsOf(sentOnly)).toEqual(["SENT"]);
  });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `pnpm --filter @replywise/sync test:int src/trash.int.test.ts`
Expected: FAIL — `Failed to resolve import "./trash"`.

- [ ] **Step 7: Implement `moveThreads`**

Create `packages/sync/src/trash.ts`:
```ts
import { TRASH_MAX_THREADS } from "@replywise/core";
import { listTrashTargets, setThreadsTrashed, type TrashTarget } from "@replywise/db";
import { type GmailModifyFactory, ProviderHttpError } from "@replywise/mail";
import {
  getValidAccessToken,
  type MailboxDeps,
  MailboxNotReadyError,
  ReauthRequiredError,
} from "@replywise/mailbox";
import { mapWithConcurrency } from "./concurrency";

/** Gmail calls in flight per request (spec M8 §2.3). */
export const TRASH_CONCURRENCY = 5;

export type TrashFailureCode =
  | "not_allowed"
  | "send_in_progress"
  | "needs_reauth"
  | "rate_limited"
  | "gmail_error";

export interface TrashFailure {
  id: string;
  code: TrashFailureCode;
}

export interface TrashOutcome {
  /** Thread ids Gmail moved, in request order. */
  done: string[];
  failed: TrashFailure[];
  /** Mailboxes of the moved threads (for the audit row). */
  mailAccountIds: string[];
}

export type TrashDirection = "trash" | "untrash";

export interface TrashDeps extends MailboxDeps {
  gmailModify: GmailModifyFactory;
}

function codeFor(error: unknown): TrashFailureCode {
  if (error instanceof ReauthRequiredError || error instanceof MailboxNotReadyError) {
    return "needs_reauth";
  }
  if (error instanceof ProviderHttpError) {
    if (error.rateLimited) return "rate_limited";
    if (error.status === 401) return "needs_reauth";
  }
  return "gmail_error";
}

type Access = { token: string } | { code: TrashFailureCode };

/**
 * Moves the user's threads to Trash or back (spec M8 §2.3). `threadIds` must be UUIDs; at most
 * TRASH_MAX_THREADS are handled. Threads of other users, of non-Gmail mailboxes or of mailboxes
 * without gmail.modify are `not_allowed`; a thread whose reply is scheduled or sending cannot be
 * trashed. Gmail is called with concurrency TRASH_CONCURRENCY; each success is relabeled locally
 * right away. Never throws for a per-thread failure.
 */
export async function moveThreads(
  deps: TrashDeps,
  input: { userId: string; threadIds: readonly string[]; direction: TrashDirection },
): Promise<TrashOutcome> {
  const ids = [...new Set(input.threadIds)].slice(0, TRASH_MAX_THREADS);
  const targets = new Map(
    (await listTrashTargets(deps.db, input.userId, ids)).map((t) => [t.id, t]),
  );
  const failed: TrashFailure[] = [];
  const eligible: TrashTarget[] = [];
  for (const id of ids) {
    const target = targets.get(id);
    if (!target || target.provider !== "gmail" || !target.canModify) {
      failed.push({ id, code: "not_allowed" });
    } else if (input.direction === "trash" && target.sendInProgress) {
      failed.push({ id, code: "send_in_progress" });
    } else {
      eligible.push(target);
    }
  }

  // One token per mailbox, outside any transaction: a refresh may call Google.
  const access = new Map<string, Access>();
  for (const mailAccountId of new Set(eligible.map((t) => t.mailAccountId))) {
    try {
      access.set(mailAccountId, {
        token: (await getValidAccessToken(deps, mailAccountId)).accessToken,
      });
    } catch (error) {
      access.set(mailAccountId, { code: codeFor(error) });
    }
  }

  const results = await mapWithConcurrency(
    eligible,
    TRASH_CONCURRENCY,
    async (target): Promise<TrashFailure | null> => {
      const granted = access.get(target.mailAccountId) ?? { code: "gmail_error" as const };
      if ("code" in granted) return { id: target.id, code: granted.code };
      const api = deps.gmailModify(granted.token);
      try {
        if (input.direction === "trash") await api.trashThread(target.providerThreadId);
        else await api.untrashThread(target.providerThreadId);
        return null;
      } catch (error) {
        return { id: target.id, code: codeFor(error) };
      }
    },
  );

  const moved = eligible.filter((_, index) => results[index] === null);
  for (const result of results) if (result) failed.push(result);
  const done = moved.map((t) => t.id);
  if (done.length > 0) {
    await setThreadsTrashed(deps.db, input.userId, done, input.direction === "trash");
  }
  return { done, failed, mailAccountIds: [...new Set(moved.map((t) => t.mailAccountId))] };
}
```

In `packages/sync/src/index.ts`, add `export * from "./trash";` after `export * from "./thread-view";`.

- [ ] **Step 8: Run the sync suite**

Run: `pnpm --filter @replywise/sync test:int`
Expected: PASS.

- [ ] **Step 9: Typecheck, format, lint and commit**

Run: `pnpm typecheck && pnpm --filter @replywise/mail test && pnpm format && pnpm lint`
Expected: PASS / no errors (the mail run re-checks the no-send guard over `packages/sync/src`).

```bash
git add packages/db/src/queries/trash.ts packages/db/src/queries/trash.int.test.ts packages/db/src/queries/threads.ts packages/db/src/queries/search.ts packages/db/src/queries/audit.ts packages/db/src/index.ts packages/sync/src/trash.ts packages/sync/src/trash.int.test.ts packages/sync/src/index.ts
git commit -m "feat(sync): move threads to Gmail Trash and back with ownership and send checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Trash Server Actions and the per-user rate limit

**Files:**
- Modify: `apps/web/src/lib/search-limit.ts` (`LimiterStore`), `apps/web/src/lib/search-limit.testing.ts`, `apps/web/src/lib/redis-limiter.ts`
- Test: `apps/web/src/lib/redis-limiter.test.ts`
- Create: `apps/web/src/lib/trash-limit.ts`, `apps/web/src/lib/trash-messages.ts`
- Test: `apps/web/src/lib/trash-limit.test.ts`, `apps/web/src/lib/trash-messages.test.ts`
- Modify: `apps/web/src/lib/sync.ts`
- Create: `apps/web/src/app/(app)/thread/trash-actions.ts`
- Test: `apps/web/src/app/(app)/thread/trash-actions.test.ts`

**Interfaces:**
- Consumes: `moveThreads`, `TrashDeps`, `TrashDirection`, `TrashFailure`, `TrashFailureCode` (Task 7); `createGmailModifyApi` (Task 6); `TRASH_MAX_THREADS` (Task 6); `insertAuditLog` with `"threads.trashed" | "threads.untrashed"` (Task 7); `getLimiterStore`, `requestContext`, `getLogger`, `errorFields` (existing web libs).
- Produces:
  - `LimiterStore.incrementBy(key: string, amount: number, ttlMs: number): Promise<number>` (INCRBY + PEXPIRE, fail closed).
  - `TRASH_OPERATIONS_PER_MINUTE = 60`; `countTrashOperations(store: LimiterStore, userId: string, count: number, now: number): Promise<boolean>`.
  - `apps/web/src/lib/trash-messages.ts` (client-safe): `interface TrashResult { trashed: string[]; failed: TrashFailure[] }`, `interface UntrashResult { restored: string[]; failed: TrashFailure[] }`, `TRASH_FAILURE_TEXT: Record<TrashFailureCode, string>`, `describeTrashResult(result: TrashResult): string`, `describeUndoResult(result: UntrashResult): string`, `RECONNECT_TO_DELETE = "Reconnect Gmail to allow deleting"`.
  - `getTrashDeps(): TrashDeps` in `apps/web/src/lib/sync.ts`.
  - `trashThreadsAction(input: { threadIds: string[] }): Promise<TrashResult>` and `untrashThreadsAction(input: { threadIds: string[] }): Promise<UntrashResult>` in `apps/web/src/app/(app)/thread/trash-actions.ts`.

**Decision (rate limit):** each request counts all its valid ids against the minute window up front (one `INCRBY`); a request that would pass 60 is refused whole (`rate_limited` for every id), and its count stays consumed. This keeps one Redis round trip and errs on the safe side.

- [ ] **Step 1: Write the failing tests**

Create `apps/web/src/lib/trash-limit.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { memoryStore } from "./search-limit.testing";
import { countTrashOperations, TRASH_OPERATIONS_PER_MINUTE } from "./trash-limit";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);

describe("countTrashOperations", () => {
  it("allows 60 thread operations per user per minute, counted by size", async () => {
    const store = memoryStore();
    expect(await countTrashOperations(store, "u1", 50, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 10, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 1, NOW)).toBe(false);
    expect(await countTrashOperations(store, "u2", TRASH_OPERATIONS_PER_MINUTE, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 1, NOW + 60_000)).toBe(true);
  });

  it("rethrows a failed count so callers fail closed", async () => {
    const store = memoryStore();
    store.incrementBy = async () => {
      throw new Error("redis limiter increment failed");
    };
    await expect(countTrashOperations(store, "u1", 1, NOW)).rejects.toThrow();
  });
});
```

Create `apps/web/src/lib/trash-messages.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { describeTrashResult, describeUndoResult } from "./trash-messages";

describe("describeTrashResult", () => {
  it("says what moved, then counts the rest by reason", () => {
    expect(describeTrashResult({ trashed: ["a"], failed: [] })).toBe("Moved to Trash");
    expect(describeTrashResult({ trashed: ["a", "b"], failed: [] })).toBe(
      "2 conversations moved to Trash",
    );
    expect(
      describeTrashResult({
        trashed: ["a", "b"],
        failed: [
          { id: "c", code: "send_in_progress" },
          { id: "d", code: "gmail_error" },
          { id: "e", code: "gmail_error" },
        ],
      }),
    ).toBe(
      "2 conversations moved to Trash. Not moved: Cancel the scheduled send first (1); Gmail did not respond — try again (2)",
    );
    expect(describeTrashResult({ trashed: [], failed: [{ id: "a", code: "rate_limited" }] })).toBe(
      "Nothing moved to Trash. Not moved: Too many deletions — try again in a minute (1)",
    );
  });
});

describe("describeUndoResult", () => {
  it("says what came back", () => {
    expect(describeUndoResult({ restored: ["a"], failed: [] })).toBe("Restored from Trash");
    expect(describeUndoResult({ restored: ["a", "b"], failed: [] })).toBe(
      "2 conversations restored",
    );
    expect(describeUndoResult({ restored: [], failed: [{ id: "a", code: "needs_reauth" }] })).toBe(
      "Nothing restored. Not restored: Reconnect Gmail in Settings → Mailboxes (1)",
    );
  });
});
```

In `apps/web/src/lib/redis-limiter.test.ts`, append:
```ts
describe("getLimiterStore incrementBy", () => {
  function storeWith(results: Array<[Error | null, unknown]> | null) {
    const calls: unknown[][] = [];
    const multi = {
      incrby: (...args: unknown[]) => {
        calls.push(["incrby", ...args]);
        return multi;
      },
      pexpire: (...args: unknown[]) => {
        calls.push(["pexpire", ...args]);
        return multi;
      },
      exec: async () => results,
    };
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      multi: () => multi,
    };
    return { store: getLimiterStore(), calls };
  }
  afterEach(() => {
    delete (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis;
  });

  it("adds the amount with INCRBY and sets the TTL", async () => {
    const { store, calls } = storeWith([
      [null, 12],
      [null, 1],
    ]);
    await expect(store.incrementBy("k", 5, 120_000)).resolves.toBe(12);
    expect(calls).toEqual([
      ["incrby", "k", 5],
      ["pexpire", "k", 120_000],
    ]);
  });

  it("fails closed when INCRBY reports an error or no result", async () => {
    await expect(
      storeWith([
        [new Error("WRONGTYPE"), null],
        [null, 1],
      ]).store.incrementBy("k", 1, 1_000),
    ).rejects.toThrow();
    await expect(storeWith(null).store.incrementBy("k", 1, 1_000)).rejects.toThrow();
  });
});
```

Create `apps/web/src/app/(app)/thread/trash-actions.test.ts`:
```ts
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LimiterStore } from "@/lib/search-limit";
import { memoryStore } from "@/lib/search-limit.testing";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const BOX = "44444444-4444-4444-8444-444444444444";

const { store, moveThreads, insertAuditLog, warn } = vi.hoisted(() => ({
  store: { current: null as LimiterStore | null },
  moveThreads: vi.fn(),
  insertAuditLog: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/redis-limiter", () => ({ getLimiterStore: () => store.current }));
vi.mock("@/lib/sync", () => ({ getTrashDeps: () => ({ deps: true }) }));
vi.mock("@/lib/mailbox", () => ({ requestContext: () => ({ ip: "10.0.0.1", userAgent: "ua" }) }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: vi.fn(), warn, error: vi.fn() }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@replywise/db", () => ({ insertAuditLog }));
vi.mock("@replywise/sync", () => ({ moveThreads }));

import { trashThreadsAction, untrashThreadsAction } from "./trash-actions";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  store.current = memoryStore();
  insertAuditLog.mockResolvedValue(undefined);
  moveThreads.mockResolvedValue({ done: [A], failed: [], mailAccountIds: [BOX] });
});

describe("trashThreadsAction", () => {
  it("moves the threads, audits ids only and returns fixed codes", async () => {
    moveThreads.mockResolvedValue({
      done: [A],
      failed: [{ id: B, code: "send_in_progress" }],
      mailAccountIds: [BOX],
    });
    const result = await trashThreadsAction({ threadIds: [A, B] });
    expect(result).toEqual({ trashed: [A], failed: [{ id: B, code: "send_in_progress" }] });
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A, B], direction: "trash" },
    );
    expect(insertAuditLog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        userId: "user-1",
        action: "threads.trashed",
        metadata: { count: 1, mailAccountIds: [BOX] },
        ip: "10.0.0.1",
      }),
    );
  });

  it("ignores empty, oversized or malformed input and reports bad ids as not allowed", async () => {
    for (const input of [
      { threadIds: [] },
      { threadIds: Array.from({ length: 51 }, () => A) },
      { threadIds: "x" },
      null,
    ]) {
      expect(await trashThreadsAction(input as unknown as { threadIds: string[] })).toEqual({
        trashed: [],
        failed: [],
      });
    }
    expect(moveThreads).not.toHaveBeenCalled();
    const result = await trashThreadsAction({ threadIds: ["../x", A] });
    expect(result.failed).toEqual([{ id: "../x", code: "not_allowed" }]);
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A], direction: "trash" },
    );
  });

  it("refuses everything over 60 operations a minute without calling Gmail", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T12:00:10Z"));
    const ids = Array.from(
      { length: 50 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    await trashThreadsAction({ threadIds: ids });
    moveThreads.mockClear();
    const result = await trashThreadsAction({ threadIds: ids.slice(0, 11) });
    expect(result.trashed).toEqual([]);
    expect(result.failed).toHaveLength(11);
    expect(result.failed.every((f) => f.code === "rate_limited")).toBe(true);
    expect(moveThreads).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter is down", async () => {
    store.current = memoryStore();
    store.current.incrementBy = async () => {
      throw new Error("redis down");
    };
    expect(await trashThreadsAction({ threadIds: [A] })).toEqual({
      trashed: [],
      failed: [{ id: A, code: "rate_limited" }],
    });
    expect(moveThreads).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith({ error: { name: "Error" } }, "trash limiter unavailable");
  });

  it("reports gmail_error for every id when the move fails unexpectedly, and audits nothing", async () => {
    moveThreads.mockRejectedValue(Object.assign(new Error("secret"), { name: "PostgresError" }));
    expect(await trashThreadsAction({ threadIds: [A, B] })).toEqual({
      trashed: [],
      failed: [
        { id: A, code: "gmail_error" },
        { id: B, code: "gmail_error" },
      ],
    });
    expect(insertAuditLog).not.toHaveBeenCalled();
  });
});

describe("untrashThreadsAction", () => {
  it("restores threads and audits threads.untrashed", async () => {
    expect(await untrashThreadsAction({ threadIds: [A] })).toEqual({ restored: [A], failed: [] });
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A], direction: "untrash" },
    );
    expect(insertAuditLog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ action: "threads.untrashed" }),
    );
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/web test src/lib/trash-limit.test.ts src/lib/trash-messages.test.ts src/lib/redis-limiter.test.ts "src/app/(app)/thread/trash-actions.test.ts"`
Expected: FAIL — missing modules `./trash-limit`, `./trash-messages`, `./trash-actions`; `store.incrementBy is not a function`.

- [ ] **Step 3: Extend the limiter store**

In `apps/web/src/lib/search-limit.ts`, add to `LimiterStore` after `increment`:
```ts
  /** INCRBY `amount` with a TTL; returns the new value. */
  incrementBy(key: string, amount: number, ttlMs: number): Promise<number>;
```

In `apps/web/src/lib/search-limit.testing.ts`, add after `increment`:
```ts
    async incrementBy(key, amount) {
      const current = keys.get(key);
      const next = (typeof current === "number" ? current : 0) + amount;
      keys.set(key, next);
      return next;
    },
```

In `apps/web/src/lib/redis-limiter.ts`:
- add above `getLimiterStore`:
```ts
/** Fail closed: a missing or failed INCR/INCRBY must never read as "0 requests so far". */
function counted(results: Array<[Error | null, unknown]> | null): number {
  const incr = results?.[0];
  if (!incr || incr[0]) throw new Error("redis limiter increment failed");
  const n = Number(incr[1]);
  if (!Number.isFinite(n)) throw new Error("redis limiter increment failed");
  return n;
}
```
- replace the body of `increment` with:
```ts
      await ready(redis);
      return counted(await redis.multi().incr(key).pexpire(key, ttlMs).exec());
```
- add after `increment`:
```ts
    async incrementBy(key, amount, ttlMs) {
      await ready(redis);
      return counted(await redis.multi().incrby(key, amount).pexpire(key, ttlMs).exec());
    },
```

Create `apps/web/src/lib/trash-limit.ts`:
```ts
import type { LimiterStore } from "./search-limit";

/** Trash and untrash thread operations per user per minute (spec M8 §2.3). */
export const TRASH_OPERATIONS_PER_MINUTE = 60;
const MINUTE_MS = 60_000;

/**
 * Counts `count` operations in the user's current minute; false once the total passes the cap.
 * Throws when Redis fails: callers treat that as `rate_limited` (fail closed).
 */
export async function countTrashOperations(
  store: LimiterStore,
  userId: string,
  count: number,
  now: number,
): Promise<boolean> {
  const window = Math.floor(now / MINUTE_MS);
  const total = await store.incrementBy(`rw:trash:count:${userId}:${window}`, count, 2 * MINUTE_MS);
  return total <= TRASH_OPERATIONS_PER_MINUTE;
}
```

- [ ] **Step 4: Add the messages, the deps and the actions**

Create `apps/web/src/lib/trash-messages.ts`:
```ts
import type { TrashFailure, TrashFailureCode } from "@replywise/sync";

export interface TrashResult {
  trashed: string[];
  failed: TrashFailure[];
}

export interface UntrashResult {
  restored: string[];
  failed: TrashFailure[];
}

/** Shown where a mailbox lacks gmail.modify (spec M8 §2.1). */
export const RECONNECT_TO_DELETE = "Reconnect Gmail to allow deleting";

export const TRASH_FAILURE_TEXT: Record<TrashFailureCode, string> = {
  not_allowed: "Not allowed for this mailbox",
  send_in_progress: "Cancel the scheduled send first",
  needs_reauth: "Reconnect Gmail in Settings → Mailboxes",
  rate_limited: "Too many deletions — try again in a minute",
  gmail_error: "Gmail did not respond — try again",
};

function failureSummary(failed: readonly TrashFailure[]): string {
  const counts = new Map<TrashFailureCode, number>();
  for (const failure of failed) counts.set(failure.code, (counts.get(failure.code) ?? 0) + 1);
  return [...counts].map(([code, n]) => `${TRASH_FAILURE_TEXT[code]} (${n})`).join("; ");
}

export function describeTrashResult(result: TrashResult): string {
  const n = result.trashed.length;
  const head =
    n === 0
      ? "Nothing moved to Trash"
      : n === 1
        ? "Moved to Trash"
        : `${n} conversations moved to Trash`;
  return result.failed.length > 0 ? `${head}. Not moved: ${failureSummary(result.failed)}` : head;
}

export function describeUndoResult(result: UntrashResult): string {
  const n = result.restored.length;
  const head =
    n === 0 ? "Nothing restored" : n === 1 ? "Restored from Trash" : `${n} conversations restored`;
  return result.failed.length > 0
    ? `${head}. Not restored: ${failureSummary(result.failed)}`
    : head;
}
```

In `apps/web/src/lib/sync.ts`:
- change the imports to `import { createGmailApi, createGmailModifyApi, type GmailApiOptions } from "@replywise/mail";` and `import type { SyncDeps, TrashDeps } from "@replywise/sync";`
- append:
```ts
/** Trash and Undo (spec M8 §2.3): the gmail.modify client, pointed at the e2e fake when set. */
export function getTrashDeps(): TrashDeps {
  return {
    ...getMailboxDeps(),
    gmailModify: (accessToken) => createGmailModifyApi(accessToken, gmailOrigin()),
  };
}
```

Create `apps/web/src/app/(app)/thread/trash-actions.ts`:
```ts
"use server";

import { TRASH_MAX_THREADS } from "@replywise/core";
import { insertAuditLog } from "@replywise/db";
import { moveThreads, type TrashDirection, type TrashFailure } from "@replywise/sync";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
import { requestContext } from "@/lib/mailbox";
import { getLimiterStore } from "@/lib/redis-limiter";
import { getTrashDeps } from "@/lib/sync";
import { countTrashOperations } from "@/lib/trash-limit";
import type { TrashResult, UntrashResult } from "@/lib/trash-messages";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 1–50 string ids, deduplicated; anything else is ignored (null). */
function parseIds(input: unknown): string[] | null {
  const raw = (input as { threadIds?: unknown } | null)?.threadIds;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > TRASH_MAX_THREADS) return null;
  return [...new Set(raw.filter((id): id is string => typeof id === "string"))];
}

async function run(
  input: unknown,
  direction: TrashDirection,
): Promise<{ done: string[]; failed: TrashFailure[] }> {
  const user = await requireUser();
  const ids = parseIds(input);
  if (!ids) return { done: [], failed: [] };
  const valid = ids.filter((id) => UUID.test(id));
  const failed: TrashFailure[] = ids
    .filter((id) => !UUID.test(id))
    .map((id) => ({ id, code: "not_allowed" }));
  if (valid.length === 0) return { done: [], failed };

  let allowed: boolean;
  try {
    allowed = await countTrashOperations(getLimiterStore(), user.id, valid.length, Date.now());
  } catch (error) {
    // Fail closed (spec M8 §2.3).
    getLogger().warn({ error: errorFields(error) }, "trash limiter unavailable");
    allowed = false;
  }
  if (!allowed) {
    return { done: [], failed: [...failed, ...valid.map((id) => ({ id, code: "rate_limited" as const }))] };
  }

  let outcome: Awaited<ReturnType<typeof moveThreads>>;
  try {
    outcome = await moveThreads(getTrashDeps(), { userId: user.id, threadIds: valid, direction });
  } catch (error) {
    getLogger().warn({ direction, error: errorFields(error) }, "trash failed");
    return { done: [], failed: [...failed, ...valid.map((id) => ({ id, code: "gmail_error" as const }))] };
  }
  if (outcome.done.length > 0) {
    const context = requestContext(await headers());
    // Ids only (spec M8 §2.3); best effort, never fails the user's action.
    await insertAuditLog(getDb(), {
      userId: user.id,
      action: direction === "trash" ? "threads.trashed" : "threads.untrashed",
      targetType: "thread",
      metadata: { count: outcome.done.length, mailAccountIds: outcome.mailAccountIds },
      ip: context.ip,
      userAgent: context.userAgent,
    }).catch(() => undefined);
  }
  return { done: outcome.done, failed: [...failed, ...outcome.failed] };
}

/** Moves 1–50 of the user's Gmail threads to Trash (spec M8 §2.3). */
export async function trashThreadsAction(input: { threadIds: string[] }): Promise<TrashResult> {
  const { done, failed } = await run(input, "trash");
  return { trashed: done, failed };
}

/** Undo: moves the threads back out of Trash. */
export async function untrashThreadsAction(input: {
  threadIds: string[];
}): Promise<UntrashResult> {
  const { done, failed } = await run(input, "untrash");
  return { restored: done, failed };
}
```

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @replywise/web test src/lib/trash-limit.test.ts src/lib/trash-messages.test.ts src/lib/redis-limiter.test.ts src/lib/search-limit.test.ts "src/app/(app)/thread/trash-actions.test.ts" "src/app/(app)/search/actions.test.ts"`
Expected: PASS.

- [ ] **Step 6: Full web unit run, no-send guard, typecheck, format, lint and commit**

Run: `pnpm --filter @replywise/web test && pnpm --filter @replywise/mail test && pnpm --filter @replywise/web typecheck && pnpm format && pnpm lint`
Expected: PASS / no errors (`keeps every send endpoint out of the web app` still passes).

```bash
git add apps/web/src/lib/search-limit.ts apps/web/src/lib/search-limit.testing.ts apps/web/src/lib/redis-limiter.ts apps/web/src/lib/redis-limiter.test.ts apps/web/src/lib/trash-limit.ts apps/web/src/lib/trash-limit.test.ts apps/web/src/lib/trash-messages.ts apps/web/src/lib/trash-messages.test.ts apps/web/src/lib/sync.ts "apps/web/src/app/(app)/thread/trash-actions.ts" "apps/web/src/app/(app)/thread/trash-actions.test.ts"
git commit -m "feat(web): trash and untrash Server Actions with a fail-closed per-user limit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Trash UI — thread Delete, row checkboxes, Delete selected, Undo toast, `#`

**Files:**
- Create: `apps/web/src/lib/keyboard.ts`, `apps/web/src/lib/last-list.ts`
- Test: `apps/web/src/lib/keyboard.test.tsx`, `apps/web/src/lib/last-list.test.ts`
- Modify: `apps/web/src/components/inbox/search-box.tsx` (uses `isTypingTarget`)
- Create: `apps/web/src/components/trash/trash-toast.tsx`, `apps/web/src/components/trash/thread-selection.tsx`, `apps/web/src/components/trash/delete-thread-button.tsx`
- Test: `apps/web/src/components/trash/trash-toast.test.tsx`, `apps/web/src/components/trash/thread-selection.test.tsx`, `apps/web/src/components/trash/delete-thread-button.test.tsx`
- Modify: `apps/web/src/app/(app)/layout.tsx`, `apps/web/src/components/inbox/thread-list.tsx`, `apps/web/src/app/(app)/search/page.tsx`, `apps/web/src/components/thread/thread-view.tsx`
- Modify: `packages/db/src/queries/threads.ts` (`ThreadDetail.mailbox.grantedScopes`), `packages/db/src/queries/mailboxes.ts` (`grantedScopes` in the summary), `packages/sync/src/thread-view.ts` (`mailbox.canTrash`)
- Test: `packages/sync/src/thread-view.int.test.ts`
- Modify: `apps/web/src/components/mailboxes/mailbox-list.tsx`

**Interfaces:**
- Consumes: `trashThreadsAction`, `untrashThreadsAction` (Task 8); `TrashResult`, `UntrashResult`, `describeTrashResult`, `describeUndoResult`, `TRASH_FAILURE_TEXT`, `RECONNECT_TO_DELETE` (Task 8); `canTrashMailbox`, `TRASH_MAX_THREADS` (Task 6).
- Produces:
  - `isTypingTarget(target: EventTarget | null): boolean` and `useKeyShortcut(key: string, handler: () => void, enabled?: boolean): void` (`lib/keyboard.ts`).
  - `rememberListPath(path: string): void`, `lastListPath(): string` (`lib/last-list.ts`, sessionStorage key `rw:last-list`, only `/inbox…`, `/other…`, `/sent…`, `/search…`; default `/inbox`).
  - `UNDO_MS = 10_000`, `TrashToastProvider`, `useTrashToast(): { showTrashResult(result: TrashResult): void; showMessage(message: string): void }`.
  - `ThreadSelection({ trashableIds: string[]; showReconnectHint: boolean; children })`, `RowCheckbox({ threadId: string; label: string })`.
  - `DeleteThreadButton({ threadId: string; canTrash: boolean })`.
  - `ThreadRows({ threads, mailboxes, now })` where `mailboxes: Array<Pick<MailAccountSummary, "id" | "provider" | "emailAddress" | "grantedScopes">>` (replaces the `ownEmails` prop).
  - `MailAccountSummary.grantedScopes: string[]`; `ThreadDetail.mailbox.grantedScopes: string[]`; `ThreadView.mailbox.canTrash: boolean`.
  - Accessible names used by e2e (Task 10): button "Delete" (thread view), checkbox "Select all on this page", checkboxes "Select {subject}", button "Delete selected", toast (`role="status"`) "Moved to Trash" / "N conversations moved to Trash" with button "Undo", then "Restored from Trash" / "N conversations restored", link "Reconnect Gmail to allow deleting".

**Decisions:** the toast provider sits in the `(app)` layout so "Moved to Trash — Undo" survives the navigation back to the list; its `role="status"` element is rendered only while a toast shows (an always-present second status region would break `getByRole("status")` in `mailboxes.spec.ts`). The thread view returns to the last list the user viewed (remembered in sessionStorage by `ThreadSelection`), falling back to `/inbox`; no URL changes. `#` counts as typing only in text-like fields: a focused row checkbox does not block it.

- [ ] **Step 1: Write the failing helper tests**

Create `apps/web/src/lib/keyboard.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { isTypingTarget, useKeyShortcut } from "./keyboard";

function Shortcut({ onHash, enabled = true }: { onHash: () => void; enabled?: boolean }) {
  useKeyShortcut("#", onHash, enabled);
  return (
    <>
      <textarea aria-label="Reply draft" />
      <input aria-label="Pick" type="checkbox" />
    </>
  );
}

describe("useKeyShortcut", () => {
  it("fires outside text fields, including on a focused checkbox", async () => {
    const onHash = vi.fn();
    render(<Shortcut onHash={onHash} />);
    await userEvent.keyboard("#");
    screen.getByRole("checkbox", { name: "Pick" }).focus();
    await userEvent.keyboard("#");
    expect(onHash).toHaveBeenCalledTimes(2);
  });

  it("is ignored while typing and when disabled", async () => {
    const onHash = vi.fn();
    const { rerender } = render(<Shortcut onHash={onHash} />);
    const textarea = screen.getByRole("textbox", { name: "Reply draft" });
    await userEvent.click(textarea);
    await userEvent.keyboard("#");
    expect(textarea).toHaveValue("#");
    textarea.blur();
    rerender(<Shortcut onHash={onHash} enabled={false} />);
    await userEvent.keyboard("#");
    expect(onHash).not.toHaveBeenCalled();
  });
});

describe("isTypingTarget", () => {
  it("treats text fields and editable content as typing", () => {
    const text = document.createElement("input");
    const box = document.createElement("input");
    box.type = "checkbox";
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("select"))).toBe(true);
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
```

Create `apps/web/src/lib/last-list.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { lastListPath, rememberListPath } from "./last-list";

beforeEach(() => window.sessionStorage.clear());

describe("last list path", () => {
  it("remembers list pages only and falls back to the inbox", () => {
    expect(lastListPath()).toBe("/inbox");
    rememberListPath("/other?tab=social");
    expect(lastListPath()).toBe("/other?tab=social");
    rememberListPath("/search?q=invoice");
    expect(lastListPath()).toBe("/search?q=invoice");
    for (const bad of ["//evil.example", "https://evil.example/inbox", "/settings/ai", "/inboxes"]) {
      rememberListPath(bad);
      expect(lastListPath(), bad).toBe("/search?q=invoice");
    }
    window.sessionStorage.setItem("rw:last-list", "//evil.example");
    expect(lastListPath()).toBe("/inbox");
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter @replywise/web test src/lib/keyboard.test.tsx src/lib/last-list.test.ts`
Expected: FAIL — `Failed to resolve import "./keyboard"` / `"./last-list"`.

- [ ] **Step 3: Implement the helpers and reuse `isTypingTarget` in the search box**

Create `apps/web/src/lib/keyboard.ts`:
```ts
import { useEffect, useRef } from "react";

const NON_TEXT_INPUTS = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "range",
  "color",
]);

/** True while the user is typing: text inputs, textareas, selects and editable content. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/** Single-key shortcut on window; ignored while typing or with Ctrl/Meta/Alt. */
export function useKeyShortcut(key: string, handler: () => void, enabled = true): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== key || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      latest.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [key, enabled]);
}
```

Create `apps/web/src/lib/last-list.ts`:
```ts
const KEY = "rw:last-list";
/** Same-origin list pages only, so the value can never redirect elsewhere. */
const LIST_PATH = /^\/(?:inbox|other|sent|search)(?:[/?]|$)/;

/** Remembers the list the user is on, so the thread view can return there after Delete. */
export function rememberListPath(path: string): void {
  if (!LIST_PATH.test(path)) return;
  try {
    window.sessionStorage.setItem(KEY, path);
  } catch {
    // Storage blocked (private mode): Delete falls back to /inbox.
  }
}

export function lastListPath(): string {
  try {
    const value = window.sessionStorage.getItem(KEY);
    if (value && LIST_PATH.test(value)) return value;
  } catch {
    // Storage blocked: fall through to the inbox.
  }
  return "/inbox";
}
```

In `apps/web/src/components/inbox/search-box.tsx`:
- add `import { isTypingTarget } from "@/lib/keyboard";` and delete `const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);`
- replace the two lines
```ts
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || TYPING_TAGS.has(target.tagName))) return;
```
with:
```ts
      if (isTypingTarget(event.target)) return;
```

Run: `pnpm --filter @replywise/web test src/lib/keyboard.test.tsx src/lib/last-list.test.ts src/components/inbox/search-box.test.tsx`
Expected: PASS.

- [ ] **Step 4: Write the failing component tests**

Create `apps/web/src/components/trash/trash-toast.test.tsx`:
```tsx
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrashToastProvider, UNDO_MS, useTrashToast } from "./trash-toast";

const { untrashThreadsAction, refresh } = vi.hoisted(() => ({
  untrashThreadsAction: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction: vi.fn(),
  untrashThreadsAction,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

function Trigger({ trashed }: { trashed: string[] }) {
  const { showTrashResult } = useTrashToast();
  return (
    <button type="button" onClick={() => showTrashResult({ trashed, failed: [] })}>
      go
    </button>
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("TrashToastProvider", () => {
  it("shows the result with Undo for 10 seconds", () => {
    vi.useFakeTimers();
    render(
      <TrashToastProvider>
        <Trigger trashed={["a", "b"]} />
      </TrashToastProvider>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 conversations moved to Trash");
    act(() => vi.advanceTimersByTime(UNDO_MS - 1));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Undo untrashes the same ids, says so and refreshes the page", async () => {
    untrashThreadsAction.mockResolvedValue({ restored: ["a"], failed: [] });
    render(
      <TrashToastProvider>
        <Trigger trashed={["a"]} />
      </TrashToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(untrashThreadsAction).toHaveBeenCalledWith({ threadIds: ["a"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Restored from Trash"),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("offers no Undo when nothing moved", () => {
    render(
      <TrashToastProvider>
        <Trigger trashed={[]} />
      </TrashToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.getByRole("status")).toHaveTextContent("Nothing moved to Trash");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});
```

Create `apps/web/src/components/trash/thread-selection.test.tsx`:
```tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lastListPath } from "@/lib/last-list";
import { RowCheckbox, ThreadSelection } from "./thread-selection";
import { TrashToastProvider } from "./trash-toast";

const { trashThreadsAction, refresh } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction,
  untrashThreadsAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

function renderList(trashableIds: string[] = ["a", "b"], showReconnectHint = false) {
  render(
    <TrashToastProvider>
      <input aria-label="Notes" />
      <ThreadSelection trashableIds={trashableIds} showReconnectHint={showReconnectHint}>
        <ul>
          {["a", "b", "c"].map((id) => (
            <li key={id}>
              <RowCheckbox threadId={id} label={`Thread ${id}`} />
            </li>
          ))}
        </ul>
      </ThreadSelection>
    </TrashToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("ThreadSelection", () => {
  it("selects every deletable row on the page and deletes them", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: ["a", "b"], failed: [] });
    renderList();
    expect(screen.getByRole("checkbox", { name: "Select Thread c" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: ["a", "b"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("2 conversations moved to Trash"),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("deletes the selection with #, but not while typing", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: ["b"], failed: [] });
    renderList();
    const row = screen.getByRole("checkbox", { name: "Select Thread b" });
    await userEvent.click(row);
    const notes = screen.getByRole("textbox", { name: "Notes" });
    await userEvent.click(notes);
    await userEvent.keyboard("#");
    expect(notes).toHaveValue("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
    row.focus();
    await userEvent.keyboard("#");
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: ["b"] });
  });

  it("links to Settings → Mailboxes when a mailbox must be reconnected", () => {
    renderList([], true);
    expect(screen.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toHaveAttribute(
      "href",
      "/settings/mailboxes",
    );
  });

  it("remembers the list the user is on", () => {
    window.history.pushState({}, "", "/other?tab=social");
    renderList();
    expect(lastListPath()).toBe("/other?tab=social");
  });
});
```

Create `apps/web/src/components/trash/delete-thread-button.test.tsx`:
```tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteThreadButton } from "./delete-thread-button";
import { TrashToastProvider } from "./trash-toast";

const THREAD = "11111111-1111-4111-8111-111111111111";
const { trashThreadsAction, push } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction,
  untrashThreadsAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

function renderButton(canTrash: boolean) {
  render(
    <TrashToastProvider>
      <DeleteThreadButton threadId={THREAD} canTrash={canTrash} />
    </TrashToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("DeleteThreadButton", () => {
  it("moves the thread to Trash and returns to the list the user came from", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    window.sessionStorage.setItem("rw:last-list", "/other");
    renderButton(true);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: [THREAD] });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/other"));
    expect(screen.getByRole("status")).toHaveTextContent("Moved to Trash");
  });

  it("deletes with #", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    renderButton(true);
    await userEvent.keyboard("#");
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: [THREAD] });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/inbox"));
  });

  it("stays on the thread and explains a refusal", async () => {
    trashThreadsAction.mockResolvedValue({
      trashed: [],
      failed: [{ id: THREAD, code: "send_in_progress" }],
    });
    renderButton(true);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cancel the scheduled send first");
    expect(push).not.toHaveBeenCalled();
  });

  it("is disabled with a reconnect link when the mailbox lacks gmail.modify", async () => {
    renderButton(false);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toHaveAttribute(
      "href",
      "/settings/mailboxes",
    );
    await userEvent.keyboard("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 5: Run them to verify they fail**

Run: `pnpm --filter @replywise/web test src/components/trash`
Expected: FAIL — `Failed to resolve import "./trash-toast"` (and the other two components).

- [ ] **Step 6: Implement the toast, the selection and the Delete button**

Create `apps/web/src/components/trash/trash-toast.tsx`:
```tsx
"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { untrashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { Button } from "@/components/ui/button";
import {
  describeTrashResult,
  describeUndoResult,
  TRASH_FAILURE_TEXT,
  type TrashResult,
} from "@/lib/trash-messages";

/** How long Undo stays available (spec M8 §2.4). */
export const UNDO_MS = 10_000;

interface Toast {
  id: number;
  message: string;
  /** Ids Undo moves back; empty hides the button. */
  undoIds: string[];
}

interface TrashToastApi {
  showTrashResult(result: TrashResult): void;
  showMessage(message: string): void;
}

const TrashToastContext = createContext<TrashToastApi | null>(null);

export function useTrashToast(): TrashToastApi {
  const api = useContext(TrashToastContext);
  if (!api) throw new Error("useTrashToast must be used inside TrashToastProvider");
  return api;
}

/** Lives in the app layout, so a toast survives the navigation back to the list. */
export function TrashToastProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [toast, setToast] = useState<Toast | null>(null);
  const [undoing, setUndoing] = useState(false);
  const counter = useRef(0);

  const show = useCallback((message: string, undoIds: string[]) => {
    counter.current += 1;
    setToast({ id: counter.current, message, undoIds });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const { id } = toast;
    const timer = setTimeout(
      () => setToast((current) => (current?.id === id ? null : current)),
      UNDO_MS,
    );
    return () => clearTimeout(timer);
  }, [toast]);

  const api = useMemo<TrashToastApi>(
    () => ({
      showTrashResult: (result) => show(describeTrashResult(result), result.trashed),
      showMessage: (message) => show(message, []),
    }),
    [show],
  );

  async function undo(ids: string[]) {
    setUndoing(true);
    try {
      show(describeUndoResult(await untrashThreadsAction({ threadIds: ids })), []);
      router.refresh();
    } catch {
      show(TRASH_FAILURE_TEXT.gmail_error, ids);
    } finally {
      setUndoing(false);
    }
  }

  return (
    <TrashToastContext value={api}>
      {children}
      {toast ? (
        <div
          role="status"
          className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4"
        >
          <div className="flex items-center gap-3 rounded-md border border-border bg-background px-4 py-2 text-sm shadow-lg">
            <span>{toast.message}</span>
            {toast.undoIds.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={undoing}
                onClick={() => void undo(toast.undoIds)}
              >
                Undo
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </TrashToastContext>
  );
}
```

Create `apps/web/src/components/trash/thread-selection.tsx`:
```tsx
"use client";

import { TRASH_MAX_THREADS } from "@replywise/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { trashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { Button } from "@/components/ui/button";
import { useKeyShortcut } from "@/lib/keyboard";
import { rememberListPath } from "@/lib/last-list";
import { RECONNECT_TO_DELETE, TRASH_FAILURE_TEXT } from "@/lib/trash-messages";
import { useTrashToast } from "./trash-toast";

interface Selection {
  selected: ReadonlySet<string>;
  trashable: ReadonlySet<string>;
  toggle(id: string, on: boolean): void;
}

const SelectionContext = createContext<Selection | null>(null);

/**
 * Row selection and "Delete selected" for one page of threads (spec M8 §2.4). `trashableIds` are
 * the rows of Gmail mailboxes with gmail.modify; other rows show a disabled checkbox.
 */
export function ThreadSelection({
  trashableIds,
  showReconnectHint,
  children,
}: {
  trashableIds: string[];
  showReconnectHint: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const { showTrashResult, showMessage } = useTrashToast();
  const trashable = useMemo(() => new Set(trashableIds), [trashableIds]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rememberListPath(`${window.location.pathname}${window.location.search}`);
  }, []);

  // After a refresh, forget rows that left the page.
  useEffect(() => {
    setSelected((current) => new Set([...current].filter((id) => trashable.has(id))));
  }, [trashable]);

  const toggle = useCallback(
    (id: string, on: boolean) => {
      setSelected((current) => {
        const next = new Set(current);
        if (on && trashable.has(id)) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    [trashable],
  );

  const deleteSelected = useCallback(async () => {
    const ids = [...selected].slice(0, TRASH_MAX_THREADS);
    if (ids.length === 0 || busy) return;
    setBusy(true);
    try {
      const result = await trashThreadsAction({ threadIds: ids });
      setSelected(new Set());
      showTrashResult(result);
      router.refresh();
    } catch {
      showMessage(TRASH_FAILURE_TEXT.gmail_error);
    } finally {
      setBusy(false);
    }
  }, [selected, busy, showTrashResult, showMessage, router]);

  useKeyShortcut("#", () => void deleteSelected(), selected.size > 0);

  const value = useMemo(() => ({ selected, trashable, toggle }), [selected, trashable, toggle]);
  const allSelected = trashable.size > 0 && [...trashable].every((id) => selected.has(id));

  return (
    <SelectionContext value={value}>
      {trashable.size > 0 || showReconnectHint ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-sm sm:px-6">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={allSelected}
              disabled={trashable.size === 0}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? new Set([...trashable].slice(0, TRASH_MAX_THREADS))
                    : new Set(),
                )
              }
            />
            Select all on this page
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selected.size === 0 || busy}
            onClick={() => void deleteSelected()}
          >
            Delete selected
          </Button>
          {showReconnectHint ? (
            <Link
              href="/settings/mailboxes"
              className="text-xs text-muted-foreground underline underline-offset-4"
            >
              {RECONNECT_TO_DELETE}
            </Link>
          ) : null}
        </div>
      ) : null}
      {children}
    </SelectionContext>
  );
}

export function RowCheckbox({ threadId, label }: { threadId: string; label: string }) {
  const selection = useContext(SelectionContext);
  if (!selection) return null;
  return (
    <div className="flex shrink-0 items-center pl-4 sm:pl-6">
      <input
        type="checkbox"
        className="size-4"
        aria-label={`Select ${label}`}
        disabled={!selection.trashable.has(threadId)}
        checked={selection.selected.has(threadId)}
        onChange={(event) => selection.toggle(threadId, event.target.checked)}
      />
    </div>
  );
}
```

Create `apps/web/src/components/trash/delete-thread-button.tsx`:
```tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { trashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { Button } from "@/components/ui/button";
import { useKeyShortcut } from "@/lib/keyboard";
import { lastListPath } from "@/lib/last-list";
import { RECONNECT_TO_DELETE, TRASH_FAILURE_TEXT } from "@/lib/trash-messages";
import { useTrashToast } from "./trash-toast";

/** Thread view Delete (Gmail mailboxes, spec M8 §2.4); `#` does the same. */
export function DeleteThreadButton({ threadId, canTrash }: { threadId: string; canTrash: boolean }) {
  const router = useRouter();
  const { showTrashResult } = useTrashToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = useCallback(async () => {
    if (!canTrash || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await trashThreadsAction({ threadIds: [threadId] });
      if (result.trashed.length === 0) {
        const failure = result.failed[0];
        setError(TRASH_FAILURE_TEXT[failure ? failure.code : "gmail_error"]);
        return;
      }
      showTrashResult(result);
      router.push(lastListPath());
    } catch {
      setError(TRASH_FAILURE_TEXT.gmail_error);
    } finally {
      setBusy(false);
    }
  }, [canTrash, busy, threadId, showTrashResult, router]);

  useKeyShortcut("#", () => void remove(), canTrash);

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!canTrash || busy}
        aria-describedby={canTrash ? undefined : "trash-reconnect-hint"}
        onClick={() => void remove()}
      >
        Delete
      </Button>
      {canTrash ? null : (
        <Link
          id="trash-reconnect-hint"
          href="/settings/mailboxes"
          className="text-xs text-muted-foreground underline underline-offset-4"
        >
          {RECONNECT_TO_DELETE}
        </Link>
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 7: Run the component tests**

Run: `pnpm --filter @replywise/web test src/components/trash`
Expected: PASS.

- [ ] **Step 8: Expose the scopes and wire the components into the pages**

In `packages/db/src/queries/mailboxes.ts`, add `grantedScopes: mailAccounts.grantedScopes,` to `summaryColumns` after `status: mailAccounts.status,`.

In `packages/db/src/queries/threads.ts`:
- in `ThreadDetail.mailbox` add `grantedScopes: string[];` after `emailAddress: string;`
- in `getThreadForUser`'s select `mailbox: { … }` add `grantedScopes: mailAccounts.grantedScopes,` after `emailAddress: mailAccounts.emailAddress,`.

In `packages/sync/src/thread-view.ts`:
- change the first import to `import { canTrashMailbox, type EmailAddress, type MailProviderId } from "@replywise/core";`
- in `ThreadView`, replace `mailbox: { provider: MailProviderId; emailAddress: string };` with:
```ts
  /** canTrash: a Gmail mailbox whose grant includes gmail.modify (spec M8 §2.1). */
  mailbox: { provider: MailProviderId; emailAddress: string; canTrash: boolean };
```
- in the returned object, replace `mailbox: { provider: detail.mailbox.provider, emailAddress: detail.mailbox.emailAddress },` with:
```ts
    mailbox: {
      provider: detail.mailbox.provider,
      emailAddress: detail.mailbox.emailAddress,
      canTrash: canTrashMailbox(detail.mailbox),
    },
```

In `packages/sync/src/thread-view.int.test.ts`, replace
```ts
    expect(view?.mailbox).toEqual({ provider: "gmail", emailAddress: "me@gmail.com" });
```
with (the fake provider grants only `FAKE_REQUIRED_SCOPES`):
```ts
    expect(view?.mailbox).toEqual({
      provider: "gmail",
      emailAddress: "me@gmail.com",
      canTrash: false,
    });
```

Replace `apps/web/src/app/(app)/layout.tsx` with:
```tsx
import { Suspense } from "react";
import { AccountMenu } from "@/components/app-shell/account-menu";
import { AppShell } from "@/components/app-shell/app-shell";
import { UserMenuSkeleton } from "@/components/app-shell/user-menu";
import { TrashToastProvider } from "@/components/trash/trash-toast";
import { loadNavCounts } from "@/lib/nav-counts";

// proxy.ts gates these routes on the session cookie; AccountMenu verifies the session itself.
// Pages that read user data must call requireUser() (data access layer) — layouts are not a gate.
export default function AppLayout({ children }: LayoutProps<"/">) {
  // Not awaited: the nav resolves it inside its own Suspense boundary (cacheComponents).
  const counts = loadNavCounts();
  return (
    <AppShell
      counts={counts}
      accountSlot={
        <Suspense fallback={<UserMenuSkeleton />}>
          <AccountMenu />
        </Suspense>
      }
    >
      {/* Holds the "Moved to Trash — Undo" toast across navigation (spec M8 §2.4). */}
      <TrashToastProvider>{children}</TrashToastProvider>
    </AppShell>
  );
}
```

In `apps/web/src/components/inbox/thread-list.tsx`:
- change the core import to `import { CATEGORY_META, canTrashMailbox, type InboxCategory } from "@replywise/core";` and add `type MailAccountSummary,` to the `@replywise/db` import (after `listSentThreads,`); add `import { RowCheckbox, ThreadSelection } from "@/components/trash/thread-selection";` after the `LocalTime` import.
- in `ThreadList`, replace
```tsx
  const now = new Date();
  const ownEmails = mailboxes.map((m) => m.emailAddress);
  return <ThreadRows threads={threads} ownEmails={ownEmails} now={now} />;
```
with:
```tsx
  const now = new Date();
  return <ThreadRows threads={threads} mailboxes={mailboxes} now={now} />;
```
- replace the whole `ThreadRows` function with:
```tsx
export type RowMailbox = Pick<
  MailAccountSummary,
  "id" | "provider" | "emailAddress" | "grantedScopes"
>;

export function ThreadRows({
  threads,
  mailboxes,
  now,
}: {
  threads: Array<InboxThread | SearchThread>;
  mailboxes: RowMailbox[];
  now: Date;
}) {
  const ownEmails = mailboxes.map((m) => m.emailAddress);
  const trashableBoxes = new Set(mailboxes.filter((m) => canTrashMailbox(m)).map((m) => m.id));
  // Gmail mailboxes connected before M8: Trash needs one reconnect (spec M8 §2.1).
  const reconnectBoxes = new Set(
    mailboxes.filter((m) => m.provider === "gmail" && !canTrashMailbox(m)).map((m) => m.id),
  );
  const trashableIds = threads.filter((t) => trashableBoxes.has(t.mailAccountId)).map((t) => t.id);
  const showReconnectHint = threads.some((t) => reconnectBoxes.has(t.mailAccountId));
  return (
    <ThreadSelection trashableIds={trashableIds} showReconnectHint={showReconnectHint}>
      <ul className="divide-y divide-border">
        {threads.map((thread) => (
          <li key={thread.id} className="flex items-stretch">
            <RowCheckbox threadId={thread.id} label={thread.subject || "(no subject)"} />
            <Link
              href={`/thread/${thread.id}`}
              data-unread={thread.isUnread ? "true" : "false"}
              className="flex min-w-0 flex-1 flex-col gap-0.5 py-3 pr-4 pl-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:pr-6"
            >
              <div className="flex items-baseline gap-3">
                {thread.isUnread ? (
                  <span
                    role="img"
                    className="size-2 shrink-0 rounded-full bg-primary"
                    aria-label="Unread"
                  />
                ) : null}
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-sm",
                    thread.isUnread && "font-semibold",
                  )}
                >
                  {formatParticipants(thread.participants, ownEmails)}
                </span>
                {thread.category ? <CategoryBadge category={thread.category} /> : null}
                {"location" in thread ? (
                  <Badge variant="outline">{LOCATION_TEXT[thread.location]}</Badge>
                ) : null}
                <LocalTime
                  iso={thread.lastMessageAt.toISOString()}
                  serverText={formatThreadTime(thread.lastMessageAt, now)}
                  className="shrink-0 text-xs text-muted-foreground"
                />
              </div>
              <p
                className={cn(
                  "truncate text-sm",
                  thread.isUnread ? "font-medium" : "text-foreground/90",
                )}
              >
                {thread.subject || "(no subject)"}
                {thread.messageCount > 1 ? (
                  <span className="ml-1.5 text-xs text-muted-foreground">
                    {thread.messageCount}
                  </span>
                ) : null}
              </p>
              <p className="truncate text-sm text-muted-foreground">{thread.snippet}</p>
              {thread.reasons?.[0] ? (
                <p className="truncate text-xs text-muted-foreground">
                  <span className="sr-only">Why: </span>
                  {thread.reasons[0]}
                </p>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </ThreadSelection>
  );
}
```

In `apps/web/src/app/(app)/search/page.tsx`, replace `ownEmails={mailboxes.map((m) => m.emailAddress)}` with `mailboxes={mailboxes}`.

In `apps/web/src/components/thread/thread-view.tsx`:
- add `import { DeleteThreadButton } from "@/components/trash/delete-thread-button";` after the `PendingRefresher` import.
- replace the `{view.mailbox.provider === "gmail" ? ( <a …>Open in Gmail …</a> ) : null}` block inside `<header>` with:
```tsx
        {view.mailbox.provider === "gmail" ? (
          <div className="flex flex-wrap items-start gap-3">
            <a
              href={gmailThreadUrl(view.mailbox.emailAddress, view.providerThreadId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              Open in Gmail <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <DeleteThreadButton threadId={view.id} canTrash={view.mailbox.canTrash} />
          </div>
        ) : null}
```

In `apps/web/src/components/mailboxes/mailbox-list.tsx`:
- add `import { canTrashMailbox } from "@replywise/core";` as the first import and `import { RECONNECT_TO_DELETE } from "@/lib/trash-messages";` after the `mailbox-messages` import.
- inside `accounts.map((account) => {`, after `const status = STATUS[account.status];` add:
```tsx
            // Connected before M8: active, but Trash needs gmail.modify (spec M8 §2.1).
            const needsTrashScope =
              account.provider === "gmail" &&
              account.status === "active" &&
              !canTrashMailbox(account) &&
              configured.includes("gmail");
```
- after the existing `{account.status !== "active" && configured.includes(account.provider) ? ( … ) : null}` Reconnect form, add:
```tsx
                {needsTrashScope ? (
                  <form action={connectMailboxAction}>
                    <input type="hidden" name="provider" value="gmail" />
                    <input type="hidden" name="loginHint" value={account.emailAddress} />
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      aria-describedby={`trash-scope-${account.id}`}
                    >
                      Reconnect
                    </Button>
                  </form>
                ) : null}
```
- after the `{account.status === "needs_reauth" ? ( <p id={`reauth-…`} …> ) : null}` block, add:
```tsx
                {needsTrashScope ? (
                  <p
                    id={`trash-scope-${account.id}`}
                    className="basis-full pl-7 text-xs text-muted-foreground"
                  >
                    {RECONNECT_TO_DELETE}: Replywise now asks Google for permission to move
                    conversations to Trash (never to delete them permanently).
                  </p>
                ) : null}
```

- [ ] **Step 9: Run the unit, sync and DB suites**

Run: `pnpm --filter @replywise/web test && pnpm --filter @replywise/sync test:int src/thread-view.int.test.ts && pnpm --filter @replywise/db test:int src/queries/threads.int.test.ts src/queries/mailboxes.int.test.ts`
Expected: PASS.

- [ ] **Step 10: Typecheck, no-send guard, format, lint and commit**

Run: `pnpm typecheck && pnpm --filter @replywise/mail test && pnpm format && pnpm lint`
Expected: PASS / no errors.

```bash
git add apps/web/src/lib/keyboard.ts apps/web/src/lib/keyboard.test.tsx apps/web/src/lib/last-list.ts apps/web/src/lib/last-list.test.ts apps/web/src/components/inbox/search-box.tsx apps/web/src/components/trash "apps/web/src/app/(app)/layout.tsx" apps/web/src/components/inbox/thread-list.tsx "apps/web/src/app/(app)/search/page.tsx" apps/web/src/components/thread/thread-view.tsx apps/web/src/components/mailboxes/mailbox-list.tsx packages/db/src/queries/threads.ts packages/db/src/queries/mailboxes.ts packages/sync/src/thread-view.ts packages/sync/src/thread-view.int.test.ts
git commit -m "feat(web): delete threads from the thread view and lists, with a 10 s Undo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: e2e — fake Gmail trash/untrash, a mailbox without gmail.modify, the Priority toggle

**Files:**
- Modify: `apps/web/e2e/fake-gmail.ts`, `apps/web/e2e/seed.ts`
- Create: `apps/web/e2e/trash.spec.ts`
- Modify: `apps/web/e2e/ai.spec.ts`, `apps/web/e2e/mailboxes.spec.ts`

**Interfaces:**
- Consumes: the UI names from Task 9 and the settings copy from Task 5; `GMAIL_SCOPES` (`@replywise/mail`, Task 6).
- Produces: `startFakeGmail` returns `{ queries, trashed: string[], untrashed: string[], close }`; seed gains `gmailMailbox(userEmail, options?: { grantedScopes?: string[] })` (default: all of `GMAIL_SCOPES`), `thread(…, { to?: string })` and `preferences(userEmail, { prioritization: "rules" | "ai" })`.

- [ ] **Step 1: Extend the fake Gmail**

In `apps/web/e2e/fake-gmail.ts`:
- replace the doc comment `/** Minimal Gmail API double: threads.list and threads.get (metadata or full). Read-only. */` with `/** Minimal Gmail API double: threads.list, threads.get (metadata or full) and threads trash/untrash. */`
- after `const queries: string[] = [];` add:
```ts
  const trashed: string[] = [];
  const untrashed: string[] = [];
```
- replace
```ts
    if (req.method !== "GET") return reply(405, { error: { code: 405 } });
    if (req.headers.authorization !== `Bearer ${FAKE_GMAIL_TOKEN}`) {
      return reply(401, { error: { code: 401 } });
    }
```
with:
```ts
    if (req.headers.authorization !== `Bearer ${FAKE_GMAIL_TOKEN}`) {
      return reply(401, { error: { code: 401 } });
    }
    const move = /^\/gmail\/v1\/users\/me\/threads\/([^/]+)\/(trash|untrash)$/.exec(url.pathname);
    if (req.method === "POST" && move) {
      const id = decodeURIComponent(move[1] ?? "");
      (move[2] === "trash" ? trashed : untrashed).push(id);
      return reply(200, { id, messages: [] });
    }
    if (req.method !== "GET") return reply(405, { error: { code: 405 } });
```
- replace the returned object with:
```ts
  return {
    queries,
    trashed,
    untrashed,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
```

- [ ] **Step 2: Extend the seed**

In `apps/web/e2e/seed.ts`:
- add `userPreferences,` to the `@replywise/db` import (after `threads,`) and `import { GMAIL_SCOPES } from "@replywise/mail";` after the `@replywise/db` import.
- in the `fn` parameter type: add `to?: string;` to the `thread` input after `replied?: boolean;`; replace `gmailMailbox: (userEmail: string) => Promise<string>;` with:
```ts
    gmailMailbox: (userEmail: string, options?: { grantedScopes?: string[] }) => Promise<string>;
    preferences: (userEmail: string, input: { prioritization: "rules" | "ai" }) => Promise<void>;
```
- in `thread`, add to the first message's `values({ … })` after `fromAddress: { name: "Ada Lovelace", address: from },`:
```ts
            toAddresses: input.to ? [{ name: null, address: input.to }] : [],
```
- replace `async gmailMailbox(userEmail) {` with `async gmailMailbox(userEmail, options = {}) {` and add to its `values({ … })` after `lastSyncedAt: new Date(),`:
```ts
            // A fresh M8 connection grants gmail.modify; tests pass fewer scopes for older ones.
            grantedScopes: options.grantedScopes ?? [...GMAIL_SCOPES],
```
- add after the `usage` method:
```ts
      async preferences(userEmail, input) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        await db
          .insert(userPreferences)
          .values({ userId: user.id, prioritization: input.prioritization })
          .onConflictDoUpdate({
            target: userPreferences.userId,
            set: { prioritization: input.prioritization },
          });
      },
```

- [ ] **Step 3: Write the trash spec**

Create `apps/web/e2e/trash.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { FAKE_GMAIL_PORT, startFakeGmail } from "./fake-gmail";
import { signUp } from "./helpers";
import { withSeed } from "./seed";

let fake: Awaited<ReturnType<typeof startFakeGmail>>;

test.beforeAll(async () => {
  fake = await startFakeGmail(FAKE_GMAIL_PORT, []);
});
test.afterAll(async () => fake.close());
test.beforeEach(() => {
  fake.trashed.length = 0;
  fake.untrashed.length = 0;
});

test("Delete in the thread view moves it to Trash, returns to the list and Undo brings it back", async ({
  page,
}) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    await seed.thread(box, { subject: "Old newsletter", snippet: "Read me", text: "Hello" });
  });
  await page.goto("/inbox");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: /Old newsletter/ }).click();
  await expect(page.getByRole("heading", { name: "Old newsletter" })).toBeVisible();

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  const toast = page.getByRole("status").filter({ hasText: "Moved to Trash" });
  await expect(toast).toBeVisible();
  await expect(main.getByRole("link", { name: /Old newsletter/ })).toHaveCount(0);
  expect(fake.trashed).toHaveLength(1);

  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restored from Trash" })).toBeVisible();
  await expect(main.getByRole("link", { name: /Old newsletter/ })).toBeVisible();
  expect(fake.untrashed).toEqual(fake.trashed);
});

test("Delete selected in Other moves several conversations at once", async ({ page }) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    for (const subject of ["Weekly sale", "Flash deal"]) {
      await seed.thread(box, {
        subject,
        snippet: "Offer",
        labels: ["CATEGORY_PROMOTIONS", "INBOX"],
      });
    }
  });
  await page.goto("/other");
  const main = page.getByRole("main");
  await expect(main.getByText("Weekly sale")).toBeVisible();
  await main.getByRole("checkbox", { name: "Select all on this page" }).check();
  await main.getByRole("button", { name: "Delete selected" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "2 conversations moved to Trash" }),
  ).toBeVisible();
  await expect(main.getByText("Weekly sale")).toHaveCount(0);
  await expect(main.getByText("Flash deal")).toHaveCount(0);
  expect(fake.trashed).toHaveLength(2);
});

test("a Gmail mailbox without gmail.modify explains how to allow deleting", async ({ page }) => {
  const email = await signUp(page);
  const threadId = await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email, {
      grantedScopes: [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
      ],
    });
    return seed.thread(box, { subject: "Contract", snippet: "Sign please", text: "Hi" });
  });

  await page.goto(`/thread/${threadId}`);
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Reconnect Gmail to allow deleting" }),
  ).toHaveAttribute("href", "/settings/mailboxes");

  await page.goto("/inbox");
  await expect(page.getByRole("checkbox", { name: "Select Contract" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toBeVisible();

  await page.goto("/settings/mailboxes");
  await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();
  expect(fake.trashed).toEqual([]);
});
```

- [ ] **Step 4: Update the AI and mailbox specs**

In `apps/web/e2e/ai.spec.ts`:
- replace the body of "inbox asks for a key when none is stored" with:
```ts
  const email = await signUp(page);
  await withSeed(async (seed) => {
    // Only users who chose AI priority need a key (spec M8 §3.3).
    await seed.preferences(email, { prioritization: "ai" });
    await seed.mailbox(email, { lastSyncedAt: new Date() });
  });
  await page.goto("/inbox/needs-reply");
  await expect(page.getByRole("link", { name: "Add key" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing in Needs Reply" })).toBeVisible();
```
- append:
```ts
test("switching Priority to Rules re-sorts the inbox with rules", async ({ page }) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    await seed.preferences(email, { prioritization: "ai" });
    const box = await seed.mailbox(email, { lastSyncedAt: new Date() });
    const thread = await seed.thread(box, {
      subject: "Quarterly numbers",
      snippet: "Board deck",
      labels: ["IMPORTANT", "INBOX"],
    });
    await seed.insight(thread, {
      category: "low_priority",
      urgency: 1,
      importance: 1,
      reasons: ["Marketing email."],
    });
  });

  await page.goto("/settings/ai");
  await expect(page.getByRole("radio", { name: /^AI\b/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Rules \(free\)/ }).check();
  await page.getByRole("button", { name: "Save priority" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Priority set to Rules" }),
  ).toBeVisible();

  await page.goto("/inbox/important");
  await expect(page.getByText("Quarterly numbers")).toBeVisible();
  await expect(page.getByText("Gmail marked it as important")).toBeVisible();
});

test("new users sort by rules without a key and see no key prompt", async ({ page }) => {
  const email = await signUp(page);
  await withSeed((seed) => seed.mailbox(email, { lastSyncedAt: new Date() }));
  await page.goto("/inbox");
  await expect(page.getByRole("link", { name: "Add key" })).toHaveCount(0);
  await page.goto("/settings/ai");
  await expect(page.getByRole("radio", { name: /^Rules \(free\)/ })).toBeChecked();
});
```

In `apps/web/e2e/mailboxes.spec.ts`, replace the expected scope string
```ts
    "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose",
```
with:
```ts
    "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.modify",
```

- [ ] **Step 5: Typecheck and lint the e2e files**

Run: `pnpm --filter @replywise/web typecheck && pnpm --filter @replywise/web test e2e/test-env.test.ts && pnpm format && pnpm lint`
Expected: no errors.

- [ ] **Step 6: Run e2e (only with enough free memory)**

Check free memory: `powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,1)"`. Only if it prints more than about 2 (GB), and no `pnpm test:int` is running, run:
`pnpm --filter @replywise/web e2e --workers=1 trash.spec.ts ai.spec.ts mailboxes.spec.ts views.spec.ts`
Expected: all pass (this builds the app first, about 15 minutes). Otherwise skip: the controller runs the full e2e in Task 11.

- [ ] **Step 7: Commit**

```bash
git add apps/web/e2e/fake-gmail.ts apps/web/e2e/seed.ts apps/web/e2e/trash.spec.ts apps/web/e2e/ai.spec.ts apps/web/e2e/mailboxes.spec.ts
git commit -m "test(e2e): trash with Undo, bulk delete, reconnect hint and the Priority toggle

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Docs and final verification

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-11-15-replywise-design.md` (§5 scopes), `docs/superpowers/notes/2026-11-16-m2-followups.md`

**Interfaces:**
- Consumes: everything above. Produces: documentation only.

- [ ] **Step 1: README**

In `README.md`, replace the first paragraph of "## AI classification" ("The worker scans every minute …") with:
```markdown
Replywise sorts the inbox into Urgent, Important, Needs Reply, Informational and Low Priority. **Rules** are the default (Settings → AI → Priority): free, instant and computed during sync from Gmail's labels (Important, starred), whether the mail was sent to you or only copied to you, automated senders (noreply, notifications, …), urgency words in the subject (urgent, ASAP, today, deadline, and Portuguese urgente, hoje, prazo) and whether you have written to the sender before. Choose **AI** to have the worker classify instead: it scans every minute for inbox threads whose newest message arrived in the last 7 days and isn't yours, and classifies each one once per new message with your key (urgency and importance from 1 to 5, whether it needs a reply, and up to three reasons). Switching back to Rules re-sorts your newest 1000 inbox threads at once. Auto-draft for Needs Reply runs only with AI.
```

Replace the line `No new Google scope is needed: \`gmail.compose\` already allows sending drafts.` with:
```markdown
No new Google scope is needed for sending: `gmail.compose` already allows sending drafts.

## Trash (M8)

- **Delete** in a Gmail thread, or tick rows and **Delete selected** (up to 50) in All mail, the AI tabs, Other, Sent and search results; `#` does the same (ignored while typing). Conversations move to Gmail's **Trash** (recoverable there for 30 days); **Undo** stays available for 10 seconds. Nothing is ever deleted permanently.
- Replywise asks Google for `gmail.modify` for this. Mailboxes connected before M8 keep syncing, drafting and sending; their Delete controls are disabled with "Reconnect Gmail to allow deleting" until you click **Reconnect** once in Settings → Mailboxes.
- A conversation whose reply is scheduled or sending cannot be deleted: cancel the send first. At most 60 trash/undo operations per user per minute.
```

- [ ] **Step 2: Parent spec §5 and the follow-up notes**

In `docs/superpowers/specs/2026-11-15-replywise-design.md` (§5, the "Scopes — Gmail" bullet), replace the text `` `gmail.readonly`, `gmail.compose` (required for `drafts.create`; Google has no draft-only scope, so the "never send" guarantee is enforced in code, §8). `` with:
```markdown
`gmail.readonly`, `gmail.compose` (required for `drafts.create`; Google has no draft-only scope, so the "never send" guarantee is enforced in code, §8), and since M8 `gmail.modify`, used only for `threads.trash` / `threads.untrash` (Delete and Undo, never permanent delete); mailboxes granted before M8 stay active and only Trash waits for a reconnect.
```
The Microsoft Graph sentence that follows on the same line stays unchanged.

In `docs/superpowers/notes/2026-11-16-m2-followups.md`, append:
```markdown

## M8 decisions to revisit

- Rule scores (urgency, importance, needsReply): urgent (4, 4, nr), important (2, 4, nr), needs_reply (2, 3, true), informational (1, 2, false), low (1, 1, false). Each derives its own category through `deriveCategory`, so `markThreadAnswered` works on rule rows unchanged.
- `thread_insights.source` ('rules' | 'ai', text + CHECK) and `user_preferences.prioritization` ('rules' default) arrive in migration 0005 without enum values (55P04). Rule rows have no `ai_provider`; a CHECK requires it for AI rows.
- Rules run inside `persistThreads` for every stored thread that is in INBOX, not Other, and whose newest message is inbound; under AI they keep an AI row for the same newest message. Existing users start on Rules but their old AI rows stay until the thread's next sync or a switch to Rules.
- Switching to Rules recomputes the newest 1000 candidate threads in the request (one transaction). Auto-draft remains tied to AI classification.
- Trash: `moveThreads` in `@replywise/sync`, concurrency 5, local labels updated right after Gmail answers. Untrash restores INBOX only when the thread has inbound mail. The 60/min limit counts a whole request up front (one INCRBY) and refuses it whole when it would pass 60.
- The thread view returns to the last list stored in sessionStorage (`rw:last-list`), default /inbox. The Undo toast lives in the `(app)` layout.
```

- [ ] **Step 3: Full verification**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: all pass.

Run (Postgres and Redis up from the main checkout's compose project): `pnpm test:int`
Expected: all pass.

Then, only if free memory is above about 2 GB (`powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,1)"`) and `pnpm test:int` has finished: `pnpm --filter @replywise/web build` (expected: build succeeds) and `E2E_SKIP_BUILD=1 pnpm --filter @replywise/web e2e --workers=1` (expected: all specs pass). Otherwise leave both to the controller and say so in the hand-off.

Manual (user, after merge): reconnect Gmail in Settings → Mailboxes, delete a real thread, check it is in Gmail's Trash, click Undo, check it is back in the inbox.

- [ ] **Step 4: Commit**

```bash
git add README.md docs/superpowers/specs/2026-11-15-replywise-design.md docs/superpowers/notes/2026-11-16-m2-followups.md
git commit -m "docs: document Trash, gmail.modify and rule-based priority (M8)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
