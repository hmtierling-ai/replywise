# M9 — Reading Pane and Draft Placeholders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Outlook-style reading pane on wide screens (list left, opened thread right, driven by `?open=<id>`), and `[placeholder]` highlighting in reply drafts that blocks sending until every placeholder is filled in.

**Architecture:** List pages read `open` from their search params. The thread list renders inside a new server `ReadingPane` layout, which streams a `ThreadPane` beside it. The pane reuses the page's thread loader, extracted to `lib/thread-view-data.ts`, and `ThreadView` in a `"pane"` variant. Placeholders are found by one pure function in `@replywise/core`. It is used by a client editor (a mirror layer behind the existing textarea), by `SendControls` and by `scheduleSendAction`.

**Tech Stack:** Next.js 16 App Router (cacheComponents, server components, server actions), React 19, Tailwind, Vitest + Testing Library (jsdom), Playwright, Biome, pnpm + Turborepo.

**Spec:** `docs/superpowers/specs/2026-12-14-m9-reading-pane-placeholders-design.md`

## Global Constraints

- All new UI text is in English. Exact strings:
  - "Select an email to read"
  - "This email could not be found"
  - "← Back"
  - "N field(s) to fill in: …"
  - "Fill in … before sending"
  - "Fill in the bracketed fields before sending."
- Placeholder: `[`, then 1–40 characters with no `[`, `]`, `\r` or `\n`, then `]`; not all whitespace.
- Reading pane breakpoint: Tailwind `lg` (1024 px). Below it, layout is decided by CSS only (no JS media queries).
- The search parameter is named `open`. Every other search parameter is kept when `open` changes.
- `/thread/<id>` keeps working as a full page. After Delete there, it still returns to the last list.
- Never read or print `.env`. e2e tests cannot run in this worktree (no `.env`). They run in PR CI, and the report must say so.
- Commits are authored as `hmtierling@gmail.com` (already the worktree's `user.email`). End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands, run from the worktree root:
  - unit tests: `pnpm --filter @replywise/core test`, `pnpm --filter @replywise/web test -- <path>`;
  - typecheck: `pnpm --filter @replywise/web typecheck`;
  - lint: `pnpm lint`.

## File structure

| File | Responsibility |
|---|---|
| `packages/core/src/placeholders.ts` (new) | `splitPlaceholders`, `findPlaceholders` |
| `apps/web/src/app/(app)/thread/[id]/send-actions.ts` | Server guard `placeholders_left` |
| `apps/web/src/lib/draft-messages.ts` | New error code and copy |
| `apps/web/src/lib/placeholder-messages.ts` (new) | Hint copy |
| `apps/web/src/components/thread/placeholder-scope.tsx` (new) | Context: live placeholders of one draft editor |
| `apps/web/src/components/thread/placeholder-editor.tsx` (new) | Textarea + highlight mirror + hint |
| `apps/web/src/components/thread/send-controls.tsx` | Blocks Send and the dialog on placeholders |
| `apps/web/src/components/thread/reply-composer.tsx` | Uses the editor inside a scope |
| `apps/web/src/lib/reading-pane.ts` (new) | `parseOpenParam`, `openHref`, `pickNeighbor` |
| `apps/web/src/components/inbox/reading-pane-context.tsx` (new) | Whether list rows are checked (for `#`) |
| `apps/web/src/components/trash/thread-selection.tsx` | Reports selection; list path ignores `open` |
| `apps/web/src/components/trash/delete-thread-button.tsx` | Pane mode: go to next; `#` yields to checked rows |
| `apps/web/src/lib/thread-view-data.ts` (new) | Thread loader moved out of the page |
| `apps/web/src/components/thread/thread-view.tsx` | `variant` and `nextThreadId` props |
| `apps/web/src/components/inbox/pane-back-link.tsx` (new) | "← Back" link that drops `open` |
| `apps/web/src/components/inbox/thread-pane.tsx` (new) | `ThreadPane`, `EmptyPane`, `PaneSkeleton` |
| `apps/web/src/components/inbox/reading-pane.tsx` (new) | Two-column layout + `LIST_PAGE_CLASS` |
| `apps/web/src/components/inbox/thread-row-link.tsx` (new) | Row link to `?open=<id>` with `aria-current` |
| `apps/web/src/components/inbox/thread-list.tsx` | Takes `openId`, renders through `ReadingPane` |
| List pages (`inbox`, `inbox/[category]`, `other`, `sent`, `search`) | Read `open`, full-width layout |
| `apps/web/e2e/*.spec.ts` | Updated and new e2e |

---

### Task 1: `findPlaceholders` / `splitPlaceholders` in core

**Files:**
- Create: `packages/core/src/placeholders.ts`
- Create: `packages/core/src/placeholders.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Produces:
  - `export interface TextPart { text: string; placeholder: boolean; start: number }`
  - `export function splitPlaceholders(text: string): TextPart[]`, where the parts concatenate back to `text`;
  - `export function findPlaceholders(text: string): string[]`, unique, in order of first appearance, brackets included (for example `"[date]"`).

- [ ] **Step 1: Write the failing test**

```ts
// packages/core/src/placeholders.test.ts
import { describe, expect, it } from "vitest";
import { findPlaceholders, splitPlaceholders } from "./placeholders";

describe("findPlaceholders", () => {
  it("finds one placeholder", () => {
    expect(findPlaceholders("We reply until [date].")).toEqual(["[date]"]);
  });
  it("finds several, unique, in order of first appearance", () => {
    expect(findPlaceholders("[name], see [date]. Again [name].")).toEqual(["[name]", "[date]"]);
  });
  it("ignores empty, blank, too long and multi-line brackets", () => {
    expect(findPlaceholders("[] [ ] [\t]")).toEqual([]);
    expect(findPlaceholders(`[${"x".repeat(41)}]`)).toEqual([]);
    expect(findPlaceholders(`[${"x".repeat(40)}]`)).toEqual([`[${"x".repeat(40)}]`]);
    expect(findPlaceholders("[da\nte]")).toEqual([]);
  });
  it("takes the innermost bracket pair when nested", () => {
    expect(findPlaceholders("[[date]]")).toEqual(["[date]"]);
  });
  it("returns nothing for text without brackets", () => {
    expect(findPlaceholders("Thanks, see you Friday.")).toEqual([]);
  });
});

describe("splitPlaceholders", () => {
  it("splits text into plain and placeholder parts that rebuild the text", () => {
    const text = "Until [date], [name].";
    const parts = splitPlaceholders(text);
    expect(parts).toEqual([
      { text: "Until ", placeholder: false, start: 0 },
      { text: "[date]", placeholder: true, start: 6 },
      { text: ", ", placeholder: false, start: 12 },
      { text: "[name]", placeholder: true, start: 14 },
      { text: ".", placeholder: false, start: 20 },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });
  it("keeps blank brackets as plain text", () => {
    expect(splitPlaceholders("a [ ] b")).toEqual([{ text: "a [ ] b", placeholder: false, start: 0 }]);
  });
  it("returns no parts for empty text", () => {
    expect(splitPlaceholders("")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @replywise/core test -- src/placeholders.test.ts`
Expected: FAIL, "Failed to resolve import ./placeholders".

- [ ] **Step 3: Write the implementation**

```ts
// packages/core/src/placeholders.ts
/** `[`, 1–40 characters without brackets or line breaks, `]` (spec M9 §2). */
const PLACEHOLDER = /\[([^[\]\r\n]{1,40})\]/g;

export interface TextPart {
  text: string;
  placeholder: boolean;
  /** Offset of the part in the original text (stable React key). */
  start: number;
}

/** Splits text into plain and placeholder parts; joining every `text` gives the input back. */
export function splitPlaceholders(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    if ((match[1] ?? "").trim() === "") continue;
    const start = match.index;
    if (start > last) parts.push({ text: text.slice(last, start), placeholder: false, start: last });
    parts.push({ text: match[0], placeholder: true, start });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), placeholder: false, start: last });
  return parts;
}

/** Placeholders left in a draft, unique, in order of first appearance (e.g. `["[date]"]`). */
export function findPlaceholders(text: string): string[] {
  return [
    ...new Set(
      splitPlaceholders(text)
        .filter((part) => part.placeholder)
        .map((part) => part.text),
    ),
  ];
}
```

Add to `packages/core/src/index.ts`, keeping the alphabetical order:

```ts
export * from "./ai";
export * from "./categories";
export * from "./mail";
export * from "./placeholders";
export * from "./rules";
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @replywise/core test` and `pnpm --filter @replywise/core typecheck`
Expected: all PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/placeholders.ts packages/core/src/placeholders.test.ts packages/core/src/index.ts
git commit -m "feat(core): findPlaceholders and splitPlaceholders for draft placeholders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Server refuses to schedule a send with placeholders left

**Files:**
- Modify: `apps/web/src/lib/draft-messages.ts` (`SendActionErrorCode`, `SEND_ACTION_ERRORS`)
- Modify: `apps/web/src/app/(app)/thread/[id]/send-actions.ts` (`scheduleSendAction`)
- Test: `apps/web/src/app/(app)/thread/[id]/send-actions.test.ts`

**Interfaces:**
- Consumes: `findPlaceholders` from `@replywise/core` (Task 1).
- Produces: `SendActionErrorCode` gains `"placeholders_left"`, with copy "Fill in the bracketed fields before sending."

- [ ] **Step 1: Write the failing test**

Append inside `describe("scheduleSendAction", …)` in `send-actions.test.ts`:

```ts
  it("refuses to schedule while bracketed placeholders are left", async () => {
    encryptor.decryptString.mockResolvedValue("Hi Ada,\n\nWe reply until [date].");
    await expect(
      scheduleSendAction({ draftId: DRAFT_ID, expectedBody: "Hi Ada,\n\nWe reply until [date]." }),
    ).resolves.toEqual({ ok: false, error: "placeholders_left" });
    expect(dbMocks.scheduleSend).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(sendActionError("placeholders_left")).toBe(
      "Fill in the bracketed fields before sending.",
    );
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @replywise/web test -- "src/app/(app)/thread/[id]/send-actions.test.ts"`
Expected: FAIL, the action resolves `{ ok: true }`.

- [ ] **Step 3: Implement**

In `apps/web/src/lib/draft-messages.ts`, add the code to the union and the map:

```ts
export type SendActionErrorCode =
  | "not_sendable"
  | "draft_changed"
  | "placeholders_left"
  | "send_rate_limited"
  | "too_late"
  | "send_still_scheduled"
  | "queue_unavailable"
  | "internal";

export const SEND_ACTION_ERRORS: Record<SendActionErrorCode, string> = {
  not_sendable: "This reply can't be sent right now. Reload the page and try again.",
  draft_changed: "The draft changed after you opened this dialog. Review it and confirm again.",
  placeholders_left: "Fill in the bracketed fields before sending.",
  send_rate_limited: "You've sent 20 replies in the last hour. Try again later.",
  too_late: "Too late to undo: the reply is already being sent.",
  send_still_scheduled:
    "Something went wrong and the reply may still be sent. Reload the page to undo it.",
  queue_unavailable: "Background service unavailable — try again. Nothing was sent.",
  internal: "Something went wrong. Nothing was sent. Try again.",
};
```

In `send-actions.ts`, add `import { findPlaceholders } from "@replywise/core";` (Biome sorts imports) and, right after the `draft_changed` check:

```ts
  if (stored !== normalizeBody(input.expectedBody)) return fail("draft_changed");
  // Spec M9 §2: a reply with "[date]"-style placeholders left is never scheduled. The signature
  // is added later by the worker and is not checked.
  if (findPlaceholders(stored).length > 0) return fail("placeholders_left");
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @replywise/web test -- "src/app/(app)/thread/[id]/send-actions.test.ts" src/lib/draft-messages.test.ts`
Expected: PASS. If `draft-messages.test.ts` enumerates every code, add `placeholders_left` there.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/draft-messages.ts "apps/web/src/app/(app)/thread/[id]/send-actions.ts" "apps/web/src/app/(app)/thread/[id]/send-actions.test.ts" apps/web/src/lib/draft-messages.test.ts
git commit -m "feat(web): refuse to schedule a send with bracketed placeholders left

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Placeholder highlight in the editor and Send blocking

**Files:**
- Create: `apps/web/src/lib/placeholder-messages.ts`, `apps/web/src/lib/placeholder-messages.test.ts`
- Create: `apps/web/src/components/thread/placeholder-scope.tsx`
- Create: `apps/web/src/components/thread/placeholder-editor.tsx`, `apps/web/src/components/thread/placeholder-editor.test.tsx`
- Modify: `apps/web/src/components/thread/send-controls.tsx`
- Modify: `apps/web/src/components/thread/send-controls.test.tsx`
- Modify: `apps/web/src/components/thread/reply-composer.tsx` (the editable `DraftItem` form)

**Interfaces:**
- Consumes: `findPlaceholders`, `splitPlaceholders` (Task 1).
- Produces:
  - `fieldsToFillText(list: readonly string[]): string` and `fillBeforeSendingText(list: readonly string[]): string`;
  - `PlaceholderScope({ children })`, `useReportPlaceholders(): ((list: readonly string[]) => void) | null`, `useLivePlaceholders(): readonly string[] | null`;
  - `PlaceholderEditor({ id, name, defaultValue, rows, maxLength })`, which renders a `<textarea id={id} name={name}>` (the id stays `draft-body-<draftId>`, which `SendControls` reads).

- [ ] **Step 1: Write the failing tests**

```ts
// apps/web/src/lib/placeholder-messages.test.ts
import { describe, expect, it } from "vitest";
import { fieldsToFillText, fillBeforeSendingText } from "./placeholder-messages";

describe("placeholder messages", () => {
  it("counts fields with the right plural", () => {
    expect(fieldsToFillText(["[date]"])).toBe("1 field to fill in: [date]");
    expect(fieldsToFillText(["[date]", "[client name]"])).toBe(
      "2 fields to fill in: [date], [client name]",
    );
  });
  it("lists every field left before sending", () => {
    expect(fillBeforeSendingText(["[date]", "[name]"])).toBe("Fill in [date], [name] before sending");
  });
});
```

```tsx
// apps/web/src/components/thread/placeholder-editor.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlaceholderEditor } from "./placeholder-editor";
import { PlaceholderScope } from "./placeholder-scope";
import { SendControls } from "./send-controls";

vi.mock("@/app/(app)/thread/[id]/send-actions", () => ({ scheduleSendAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

function renderDraft(body: string) {
  render(
    <PlaceholderScope>
      <PlaceholderEditor id="draft-body-d1" name="body" defaultValue={body} rows={4} maxLength={20000} />
      <SendControls draftId="d1" savedBody={body} to="ada@example.com" subject="Re: Hi" />
    </PlaceholderScope>,
  );
}

describe("PlaceholderEditor", () => {
  it("highlights placeholders and lists them under the editor", () => {
    renderDraft("We reply until [date].");
    expect(screen.getByText("1 field to fill in: [date]")).toBeInTheDocument();
    const mark = document.querySelector("mark");
    expect(mark).toHaveTextContent("[date]");
    expect(screen.getByRole("textbox", { name: "" })).toHaveAccessibleDescription(
      "1 field to fill in: [date]",
    );
  });

  it("disables Send until every placeholder is filled in", async () => {
    renderDraft("We reply until [date].");
    const send = screen.getByRole("button", { name: "Send…" });
    expect(send).toBeDisabled();
    expect(screen.getByText("Fill in [date] before sending")).toBeInTheDocument();

    const box = screen.getByRole("textbox");
    await userEvent.clear(box);
    await userEvent.type(box, "We reply until Friday.");
    expect(screen.queryByText(/field to fill in/)).not.toBeInTheDocument();
    expect(document.querySelector("mark")).toBeNull();
    expect(screen.getByRole("button", { name: "Send…" })).toBeEnabled();
  });
});
```

In `send-controls.test.tsx`, add a test for a saved body with a placeholder, rendered **without** a scope (the "Try again" path):

```tsx
  it("blocks sending a saved body that still has placeholders", async () => {
    render(
      <SendControls draftId="d3" savedBody="Until [date]." to="ada@example.com" subject="Re: Hi" />,
    );
    expect(screen.getByRole("button", { name: "Send…" })).toBeDisabled();
    expect(screen.getByText("Fill in [date] before sending")).toBeInTheDocument();
  });
```

Reuse the file's existing mocks. If it has none for `next/navigation` or the send action, copy the two `vi.mock` lines from the editor test above.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @replywise/web test -- src/lib/placeholder-messages.test.ts src/components/thread/placeholder-editor.test.tsx src/components/thread/send-controls.test.tsx`
Expected: FAIL, missing modules and the Send button enabled.

- [ ] **Step 3: Implement the messages and the scope**

```ts
// apps/web/src/lib/placeholder-messages.ts
/** Hint under the reply editor (spec M9 §2). */
export function fieldsToFillText(list: readonly string[]): string {
  const n = list.length;
  return `${n} ${n === 1 ? "field" : "fields"} to fill in: ${list.join(", ")}`;
}

/** Why Send is disabled (spec M9 §2). */
export function fillBeforeSendingText(list: readonly string[]): string {
  return `Fill in ${list.join(", ")} before sending`;
}
```

```tsx
// apps/web/src/components/thread/placeholder-scope.tsx
"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

type Report = (list: readonly string[]) => void;

interface Scope {
  /** Placeholders in the editor right now; null until the editor reports. */
  list: readonly string[] | null;
  report: Report;
}

const PlaceholderContext = createContext<Scope | null>(null);

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Shares one draft editor's live placeholders with its Send button (spec M9 §2). */
export function PlaceholderScope({ children }: { children: ReactNode }) {
  const [list, setList] = useState<readonly string[] | null>(null);
  const report = useCallback<Report>(
    (next) => setList((current) => (current && same(current, next) ? current : [...next])),
    [],
  );
  const value = useMemo(() => ({ list, report }), [list, report]);
  return <PlaceholderContext value={value}>{children}</PlaceholderContext>;
}

export function useReportPlaceholders(): Report | null {
  return useContext(PlaceholderContext)?.report ?? null;
}

/** Null outside a scope or before the editor reported: callers fall back to the saved body. */
export function useLivePlaceholders(): readonly string[] | null {
  return useContext(PlaceholderContext)?.list ?? null;
}
```

- [ ] **Step 4: Implement the editor**

```tsx
// apps/web/src/components/thread/placeholder-editor.tsx
"use client";

import { findPlaceholders, splitPlaceholders } from "@replywise/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { fieldsToFillText } from "@/lib/placeholder-messages";
import { useReportPlaceholders } from "./placeholder-scope";

// Mirror and textarea must share every box and text metric, or the highlight drifts.
const BOX =
  "rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap break-words [scrollbar-gutter:stable]";

/**
 * The reply editor (spec M9 §2): the same plain textarea as before, with an aria-hidden mirror
 * behind it that paints "[date]"-style placeholders amber, and a hint listing what is left.
 */
export function PlaceholderEditor({
  id,
  name,
  defaultValue,
  rows,
  maxLength,
}: {
  id: string;
  name: string;
  defaultValue: string;
  rows: number;
  maxLength: number;
}) {
  const [text, setText] = useState(defaultValue);
  const mirror = useRef<HTMLDivElement>(null);
  const report = useReportPlaceholders();
  const found = useMemo(() => findPlaceholders(text), [text]);
  useEffect(() => {
    report?.(found);
  }, [report, found]);
  const hintId = `${id}-fields`;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative rounded-lg bg-background">
        <div
          ref={mirror}
          aria-hidden
          className={`${BOX} pointer-events-none absolute inset-0 overflow-hidden border-transparent text-transparent`}
        >
          {splitPlaceholders(text).map((part) =>
            part.placeholder ? (
              <mark
                key={part.start}
                className="rounded-sm bg-amber-200 text-transparent dark:bg-amber-500/40"
              >
                {part.text}
              </mark>
            ) : (
              <span key={part.start}>{part.text}</span>
            ),
          )}
          {/* Keeps a trailing newline's line box, so both layers have the same height. */}
          {"​"}
        </div>
        <textarea
          id={id}
          name={name}
          value={text}
          rows={rows}
          maxLength={maxLength}
          aria-describedby={found.length > 0 ? hintId : undefined}
          onChange={(event) => setText(event.target.value)}
          onScroll={(event) => {
            if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;
          }}
          className={`${BOX} relative block w-full border-border bg-transparent`}
        />
      </div>
      {found.length > 0 ? (
        <p id={hintId} className="text-xs text-amber-700 dark:text-amber-400">
          {fieldsToFillText(found)}
        </p>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 5: Block Send in `SendControls`**

In `send-controls.tsx`, add these imports:

```ts
import { findPlaceholders } from "@replywise/core";
import { useLivePlaceholders } from "@/components/thread/placeholder-scope";
import { fillBeforeSendingText } from "@/lib/placeholder-messages";
```

Then, inside the component, after the existing state hooks:

```ts
  // Spec M9 §2: the live editor text when inside a PlaceholderScope, else the saved body.
  const live = useLivePlaceholders();
  const left = live ?? findPlaceholders(savedBody);
  const savedLeft = findPlaceholders(savedBody);
  const blockId = `send-block-${draftId}`;
```

Make the trigger render the button plus the hint. Replace the `<AlertDialogTrigger asChild>…</AlertDialogTrigger>` block with:

```tsx
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          disabled={disabled || left.length > 0}
          aria-describedby={left.length > 0 ? blockId : undefined}
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      {left.length > 0 ? (
        <span id={blockId} className="text-xs text-amber-700 dark:text-amber-400">
          {fillBeforeSendingText(left)}
        </span>
      ) : null}
```

In the dialog body, give a saved placeholder the same treatment as unsaved edits. Replace the `{dirty ? (…) : (…)}` expression with:

```tsx
        {dirty ? (
          <p role="alert" className="text-sm text-destructive">
            You have unsaved edits. Click "Save edits" first, then send.
          </p>
        ) : savedLeft.length > 0 ? (
          <p role="alert" className="text-sm text-destructive">
            {fillBeforeSendingText(savedLeft)}
          </p>
        ) : (
          /* existing <div className="flex flex-col gap-2 text-sm"> preview block, unchanged */
        )}
```

Change the footer condition `{dirty ? null : (` to `{dirty || savedLeft.length > 0 ? null : (`.

- [ ] **Step 6: Use the editor in the reply composer**

In `reply-composer.tsx` (editable `DraftItem` branch), add these imports:

```ts
import { PlaceholderEditor } from "@/components/thread/placeholder-editor";
import { PlaceholderScope } from "@/components/thread/placeholder-scope";
```

Wrap the returned `<form className="flex flex-col gap-2">…</form>` in `<PlaceholderScope>…</PlaceholderScope>`. Replace the `<textarea id={`draft-body-${draft.id}`} … />` element with:

```tsx
      <PlaceholderEditor
        id={`draft-body-${draft.id}`}
        name="body"
        defaultValue={draft.body ?? ""}
        rows={10}
        maxLength={20000}
      />
```

Keep the `<label htmlFor={`draft-body-${draft.id}`} className="sr-only">Reply draft</label>` as it is.

- [ ] **Step 7: Run tests, typecheck and lint**

Run: `pnpm --filter @replywise/web test` then `pnpm --filter @replywise/web typecheck` then `pnpm lint`
Expected: all PASS. Existing `send-controls.test.tsx` cases use bodies without brackets, so they are unaffected. If any existing composer test asserts on a raw `<textarea>` attribute that moved, update the assertion to the same attribute on the new textarea.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/lib/placeholder-messages.ts apps/web/src/lib/placeholder-messages.test.ts apps/web/src/components/thread/placeholder-scope.tsx apps/web/src/components/thread/placeholder-editor.tsx apps/web/src/components/thread/placeholder-editor.test.tsx apps/web/src/components/thread/send-controls.tsx apps/web/src/components/thread/send-controls.test.tsx apps/web/src/components/thread/reply-composer.tsx
git commit -m "feat(web): highlight [placeholders] in reply drafts and block Send until filled

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Reading-pane URL helpers

**Files:**
- Create: `apps/web/src/lib/reading-pane.ts`, `apps/web/src/lib/reading-pane.test.ts`
- Modify: `apps/web/src/lib/last-list.ts`, `apps/web/src/lib/last-list.test.ts`

**Interfaces:**
- Produces:
  - `OPEN_PARAM = "open"`;
  - `parseOpenParam(raw: unknown): string | null`;
  - `openHref(pathname: string, search: string, threadId: string | null): string`;
  - `pickNeighbor(ids: readonly string[], openId: string): string | null`.
- `rememberListPath` stores the path **without** `open`.

- [ ] **Step 1: Write the failing tests**

```ts
// apps/web/src/lib/reading-pane.test.ts
import { describe, expect, it } from "vitest";
import { openHref, parseOpenParam, pickNeighbor } from "./reading-pane";

describe("parseOpenParam", () => {
  it("accepts a single non-empty string up to 64 characters", () => {
    expect(parseOpenParam("abc")).toBe("abc");
    expect(parseOpenParam("x".repeat(64))).toBe("x".repeat(64));
  });
  it("rejects missing, empty, repeated and oversized values", () => {
    expect(parseOpenParam(undefined)).toBeNull();
    expect(parseOpenParam("")).toBeNull();
    expect(parseOpenParam(["a", "b"])).toBeNull();
    expect(parseOpenParam("x".repeat(65))).toBeNull();
  });
});

describe("openHref", () => {
  it("sets open and keeps the other parameters", () => {
    expect(openHref("/search", "q=invoice", "t1")).toBe("/search?q=invoice&open=t1");
    expect(openHref("/other", "tab=social&open=t0", "t1")).toBe("/other?tab=social&open=t1");
  });
  it("drops open when no thread is given", () => {
    expect(openHref("/inbox", "open=t1", null)).toBe("/inbox");
    expect(openHref("/search", "q=a&open=t1", null)).toBe("/search?q=a");
  });
});

describe("pickNeighbor", () => {
  const ids = ["a", "b", "c"];
  it("prefers the next row, then the previous one", () => {
    expect(pickNeighbor(ids, "a")).toBe("b");
    expect(pickNeighbor(ids, "b")).toBe("c");
    expect(pickNeighbor(ids, "c")).toBe("b");
  });
  it("returns null for the only row or a thread not in the list", () => {
    expect(pickNeighbor(["a"], "a")).toBeNull();
    expect(pickNeighbor(ids, "zzz")).toBeNull();
  });
});
```

Add to `last-list.test.ts`:

```ts
  it("forgets the opened thread when remembering a list", () => {
    rememberListPath("/search?q=a&open=11111111-1111-4111-8111-111111111111");
    expect(lastListPath()).toBe("/search?q=a");
  });
```

If the test file imports differently, follow its existing import of `rememberListPath` and `lastListPath`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @replywise/web test -- src/lib/reading-pane.test.ts src/lib/last-list.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

```ts
// apps/web/src/lib/reading-pane.ts
/** Search parameter holding the thread shown in the reading pane (spec M9 §1). */
export const OPEN_PARAM = "open";

/** The opened thread id from the search params; validation happens in the loader. */
export function parseOpenParam(raw: unknown): string | null {
  return typeof raw === "string" && raw.length > 0 && raw.length <= 64 ? raw : null;
}

/** The same list page with `open` set to `threadId` (or removed), keeping other parameters. */
export function openHref(pathname: string, search: string, threadId: string | null): string {
  const params = new URLSearchParams(search);
  if (threadId) params.set(OPEN_PARAM, threadId);
  else params.delete(OPEN_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** The thread to show after the open one is deleted: the next row, else the previous one. */
export function pickNeighbor(ids: readonly string[], openId: string): string | null {
  const index = ids.indexOf(openId);
  if (index === -1) return null;
  return ids[index + 1] ?? ids[index - 1] ?? null;
}
```

In `last-list.ts`, strip `open` before storing:

```ts
import { OPEN_PARAM } from "./reading-pane";

export function rememberListPath(path: string): void {
  if (!LIST_PATH.test(path)) return;
  const url = new URL(path, "http://local");
  url.searchParams.delete(OPEN_PARAM);
  try {
    window.sessionStorage.setItem(KEY, url.pathname + url.search);
  } catch {
    // Storage blocked (private mode): Delete falls back to /inbox.
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @replywise/web test -- src/lib/reading-pane.test.ts src/lib/last-list.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/reading-pane.ts apps/web/src/lib/reading-pane.test.ts apps/web/src/lib/last-list.ts apps/web/src/lib/last-list.test.ts
git commit -m "feat(web): reading-pane URL helpers; last list path forgets the open thread

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Delete from the pane and `#` precedence

**Files:**
- Create: `apps/web/src/components/inbox/reading-pane-context.tsx`
- Modify: `apps/web/src/components/trash/thread-selection.tsx`
- Modify: `apps/web/src/components/trash/delete-thread-button.tsx`
- Test: `apps/web/src/components/trash/delete-thread-button.test.tsx`

**Interfaces:**
- Consumes: `openHref` (Task 4).
- Produces:
  - `ReadingPaneProvider({ children })`, `useReportSelection(size: number): void`, `useRowsSelected(): boolean`;
  - `DeleteThreadButton({ threadId, canTrash, pane?: { nextId: string | null } })`.

- [ ] **Step 1: Write the failing tests**

Change the `next/navigation` mock in `delete-thread-button.test.tsx` so it also serves the pathname and search params:

```tsx
const { trashThreadsAction, push, nav } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  push: vi.fn(),
  nav: { pathname: "/inbox", search: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
```

Reset `nav.pathname = "/inbox"; nav.search = "";` in `beforeEach`. Add these imports and tests:

```tsx
import { ReadingPaneProvider, useReportSelection } from "@/components/inbox/reading-pane-context";

function CheckedRows({ count }: { count: number }) {
  useReportSelection(count);
  return null;
}

  it("in the pane, opens the next thread after Delete and keeps other parameters", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    nav.pathname = "/search";
    nav.search = `q=bill&open=${THREAD}`;
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: "next-id" }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/search?q=bill&open=next-id"));
  });

  it("in the pane, closes the pane when there is no next thread", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    nav.search = `open=${THREAD}`;
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: null }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/inbox"));
  });

  it("leaves # to the list while rows are checked", async () => {
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <CheckedRows count={2} />
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: null }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.keyboard("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @replywise/web test -- src/components/trash/delete-thread-button.test.tsx`
Expected: FAIL, the module `reading-pane-context` is missing.

- [ ] **Step 3: Implement the context**

```tsx
// apps/web/src/components/inbox/reading-pane-context.tsx
"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

interface PaneState {
  checked: number;
  setChecked(count: number): void;
}

const ReadingPaneContext = createContext<PaneState | null>(null);

/** Lets the pane's Delete know whether list rows are checked (spec M9 §1: `#` precedence). */
export function ReadingPaneProvider({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState(0);
  const value = useMemo(() => ({ checked, setChecked }), [checked]);
  return <ReadingPaneContext value={value}>{children}</ReadingPaneContext>;
}

/** Called by the list's selection; a no-op outside a reading pane. */
export function useReportSelection(size: number): void {
  const setChecked = useContext(ReadingPaneContext)?.setChecked;
  useEffect(() => {
    if (!setChecked) return;
    setChecked(size);
    return () => setChecked(0);
  }, [setChecked, size]);
}

export function useRowsSelected(): boolean {
  return (useContext(ReadingPaneContext)?.checked ?? 0) > 0;
}
```

- [ ] **Step 4: Update `DeleteThreadButton`**

Changes in `delete-thread-button.tsx`:

```tsx
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRowsSelected } from "@/components/inbox/reading-pane-context";
import { openHref } from "@/lib/reading-pane";

/** Thread view Delete (Gmail mailboxes, spec M8 §2.4); `#` does the same. In the reading pane
 * (spec M9 §1) it opens the next thread instead of returning to the list, and `#` is left to the
 * list while rows are checked. */
export function DeleteThreadButton({
  threadId,
  canTrash,
  pane,
}: {
  threadId: string;
  canTrash: boolean;
  pane?: { nextId: string | null };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const rowsSelected = useRowsSelected();
```

In `remove`, replace `router.push(lastListPath());` with:

```ts
      router.push(pane ? openHref(pathname, search, pane.nextId) : lastListPath());
```

Add `pane, pathname, search` to the `useCallback` dependency array. Change the shortcut to:

```ts
  useKeyShortcut("#", () => void remove(), canTrash && !rowsSelected);
```

- [ ] **Step 5: Update `ThreadSelection`**

In `thread-selection.tsx`:

```tsx
import { useReportSelection } from "@/components/inbox/reading-pane-context";
import { openHref } from "@/lib/reading-pane";
```

Replace the `listPath` computation with:

```ts
  const pathname = usePathname();
  const query = useSearchParams().toString();
  // Opening a thread in the pane (`open`) is not a new list: keep the selection.
  const listPath = openHref(pathname, query, null);
```

After the `toggle` callback, add `useReportSelection(selected.size);`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `pnpm --filter @replywise/web test -- src/components/trash`
Expected: PASS, including the existing `thread-selection.test.tsx`. If its `next/navigation` mock lacks `usePathname`/`useSearchParams`, it already has them, because the component used both before.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/inbox/reading-pane-context.tsx apps/web/src/components/trash/thread-selection.tsx apps/web/src/components/trash/delete-thread-button.tsx apps/web/src/components/trash/delete-thread-button.test.tsx
git commit -m "feat(web): pane Delete opens the next thread; # yields to checked rows

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Thread loader extraction, `ThreadView` pane variant and `ThreadPane`

**Files:**
- Create: `apps/web/src/lib/thread-view-data.ts`
- Modify: `apps/web/src/app/(app)/thread/[id]/page.tsx`
- Modify: `apps/web/src/components/thread/thread-view.tsx`
- Create: `apps/web/src/components/inbox/pane-back-link.tsx`
- Create: `apps/web/src/components/inbox/thread-pane.tsx`, `apps/web/src/components/inbox/thread-pane.test.tsx`

**Interfaces:**
- Consumes: `openHref` (Task 4), `DeleteThreadButton` `pane` prop (Task 5).
- Produces:
  - `export type ThreadViewData = Omit<ComponentProps<typeof ThreadView>, "variant" | "nextThreadId">`;
  - `export async function loadThreadViewProps(userId: string, threadId: string): Promise<ThreadViewData | null>`;
  - `ThreadView` props gain `variant?: "page" | "pane"` (default `"page"`) and `nextThreadId?: string | null`;
  - `ThreadPane({ threadId, nextId }: { threadId: string; nextId: string | null })` (async server component), `EmptyPane()`, `PaneSkeleton()`.

- [ ] **Step 1: Write the failing test**

```tsx
// apps/web/src/components/inbox/thread-pane.test.tsx
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadThreadViewProps } = vi.hoisted(() => ({ loadThreadViewProps: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/thread-view-data", () => ({ loadThreadViewProps }));
vi.mock("@/components/thread/thread-view", () => ({
  ThreadView: (props: { variant?: string; nextThreadId?: string | null }) => (
    <div data-testid="thread-view">
      {props.variant}:{String(props.nextThreadId)}
    </div>
  ),
}));

import { EmptyPane, ThreadPane } from "./thread-pane";

beforeEach(() => vi.clearAllMocks());

describe("ThreadPane", () => {
  it("shows a not-found message inside the pane for an unknown thread", async () => {
    loadThreadViewProps.mockResolvedValue(null);
    render(await ThreadPane({ threadId: "nope", nextId: null }));
    expect(screen.getByRole("heading", { name: "This email could not be found" })).toBeVisible();
    expect(loadThreadViewProps).toHaveBeenCalledWith("user-1", "nope");
  });

  it("renders the thread in the pane variant with the next thread id", async () => {
    loadThreadViewProps.mockResolvedValue({});
    render(await ThreadPane({ threadId: "t1", nextId: "t2" }));
    expect(screen.getByTestId("thread-view")).toHaveTextContent("pane:t2");
  });
});

describe("EmptyPane", () => {
  it("asks the user to pick an email", () => {
    render(<EmptyPane />);
    expect(screen.getByText("Select an email to read")).toBeVisible();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @replywise/web test -- src/components/inbox/thread-pane.test.tsx`
Expected: FAIL, the module is missing.

- [ ] **Step 3: Extract the loader**

Create `apps/web/src/lib/thread-view-data.ts`. Move into it **the whole body** of `ThreadContent` from `thread/[id]/page.tsx`, from `if (!UUID.test(id))` through the `pending` computation, with these changes:
- the function is `export async function loadThreadViewProps(userId: string, threadId: string): Promise<ThreadViewData | null>`;
- `if (!UUID.test(threadId)) return null;` and `if (!view) return null;` replace the two `notFound()` calls;
- `user.id` becomes `userId`;
- it returns the props object `{ view, insight, summary, summaryStuck, drafts, defaultTone: prefs.defaultTone, hasValidKey: credential?.status === "valid", pending, now }` instead of rendering `<ThreadView …/>`.

Move all the imports this body uses (`@replywise/core`, `@replywise/crypto`, `@replywise/db`, `@replywise/sync`, `connection`, `DraftView`, `getEncryptor`, `getDb`, `isOlderThan`, `getSyncDeps`) and the `UUID` constant with it. Add:

```ts
import type { ComponentProps } from "react";
import type { ThreadView } from "@/components/thread/thread-view";

export type ThreadViewData = Omit<ComponentProps<typeof ThreadView>, "variant" | "nextThreadId">;
```

Then shrink the page to:

```tsx
// apps/web/src/app/(app)/thread/[id]/page.tsx
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ThreadView } from "@/components/thread/thread-view";
import { requireUser } from "@/lib/auth";
import { loadThreadViewProps } from "@/lib/thread-view-data";

export const metadata = { title: "Thread" };

async function ThreadContent({ params }: { params: PageProps<"/thread/[id]">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const props = await loadThreadViewProps(user.id, id);
  if (!props) notFound();
  return <ThreadView {...props} />;
}

export default function ThreadPage({ params }: PageProps<"/thread/[id]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-64 w-full max-w-3xl animate-pulse px-6 py-6" />}>
      <ThreadContent params={params} />
    </Suspense>
  );
}
```

- [ ] **Step 4: Add the pane variant to `ThreadView`**

Create the back link:

```tsx
// apps/web/src/components/inbox/pane-back-link.tsx
"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { openHref } from "@/lib/reading-pane";

/** Narrow screens show only the pane: this returns to the list (spec M9 §1). */
export function PaneBackLink() {
  const href = openHref(usePathname(), useSearchParams().toString(), null);
  return (
    <Link href={href} className="text-sm text-muted-foreground hover:text-foreground lg:hidden">
      ← Back
    </Link>
  );
}
```

In `thread-view.tsx`, add `import { PaneBackLink } from "@/components/inbox/pane-back-link";`. Add `variant = "page"` and `nextThreadId = null` to the destructured props, typed `variant?: "page" | "pane"; nextThreadId?: string | null;`. Replace the opening of the `article` and its header:

```tsx
  const inPane = variant === "pane";
  const Heading = inPane ? "h2" : "h1";
  return (
    <article
      className={inPane ? "w-full px-4 py-6 sm:px-6" : "mx-auto w-full max-w-3xl px-4 py-6 sm:px-6"}
    >
      {inPane ? (
        <PaneBackLink />
      ) : (
        <Link href="/inbox" className="text-sm text-muted-foreground hover:text-foreground">
          ← All mail
        </Link>
      )}
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <Heading className="text-xl font-semibold tracking-tight">
          {view.subject || "(no subject)"}
        </Heading>
```

and pass the pane to Delete:

```tsx
            <DeleteThreadButton
              threadId={view.id}
              canTrash={view.mailbox.canTrash}
              {...(inPane ? { pane: { nextId: nextThreadId } } : {})}
            />
```

The rest of `ThreadView` is unchanged.

- [ ] **Step 5: Create `ThreadPane`**

```tsx
// apps/web/src/components/inbox/thread-pane.tsx
import { Inbox } from "lucide-react";
import { ThreadView } from "@/components/thread/thread-view";
import { requireUser } from "@/lib/auth";
import { loadThreadViewProps } from "@/lib/thread-view-data";

function PaneMessage({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-muted">
        <Inbox className="size-5 text-muted-foreground" aria-hidden />
      </div>
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

/** Right column with nothing opened (spec M9 §1). */
export function EmptyPane() {
  return <PaneMessage title="Select an email to read" />;
}

export function PaneSkeleton() {
  return <div className="h-64 w-full animate-pulse px-6 py-6" aria-hidden />;
}

/**
 * The opened thread beside the list (spec M9 §1): same loader and checks as /thread/<id>.
 * Unknown or foreign ids stay inside the pane instead of a 404 page.
 */
export async function ThreadPane({ threadId, nextId }: { threadId: string; nextId: string | null }) {
  const user = await requireUser();
  const props = await loadThreadViewProps(user.id, threadId);
  if (!props) {
    return (
      <PaneMessage
        title="This email could not be found"
        description="It may have been deleted or belong to another account."
      />
    );
  }
  return <ThreadView {...props} variant="pane" nextThreadId={nextId} />;
}
```

- [ ] **Step 6: Run tests, typecheck and lint**

Run: `pnpm --filter @replywise/web test` then `pnpm --filter @replywise/web typecheck` then `pnpm lint`
Expected: PASS. `/thread/<id>` behaves exactly as before.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/lib/thread-view-data.ts "apps/web/src/app/(app)/thread/[id]/page.tsx" apps/web/src/components/thread/thread-view.tsx apps/web/src/components/inbox/pane-back-link.tsx apps/web/src/components/inbox/thread-pane.tsx apps/web/src/components/inbox/thread-pane.test.tsx
git commit -m "feat(web): shared thread loader, ThreadView pane variant and ThreadPane

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Reading-pane layout, row links and list pages

**Files:**
- Create: `apps/web/src/components/inbox/reading-pane.tsx`
- Create: `apps/web/src/components/inbox/thread-row-link.tsx`, `apps/web/src/components/inbox/thread-row-link.test.tsx`
- Modify: `apps/web/src/components/inbox/thread-list.tsx`
- Modify: `apps/web/src/app/(app)/inbox/page.tsx`, `apps/web/src/app/(app)/inbox/[category]/page.tsx`, `apps/web/src/app/(app)/other/page.tsx`, `apps/web/src/app/(app)/sent/page.tsx`, `apps/web/src/app/(app)/search/page.tsx`

**Interfaces:**
- Consumes:
  - `parseOpenParam`, `openHref`, `pickNeighbor` (Task 4);
  - `ReadingPaneProvider` (Task 5);
  - `ThreadPane`, `EmptyPane`, `PaneSkeleton` (Task 6).
- Produces:
  - `LIST_PAGE_CLASS: string`;
  - `ReadingPane({ list, openId, rowIds })`;
  - `ThreadRowLink({ threadId, unread, className, children })`;
  - `ThreadList({ view, openId })`.

- [ ] **Step 1: Write the failing test**

```tsx
// apps/web/src/components/inbox/thread-row-link.test.tsx
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/search", search: "q=bill" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { ThreadRowLink } from "./thread-row-link";

beforeEach(() => {
  nav.pathname = "/search";
  nav.search = "q=bill";
});

describe("ThreadRowLink", () => {
  it("opens the thread in the pane and keeps the search", () => {
    render(<ThreadRowLink threadId="t1" unread={false}>Row</ThreadRowLink>);
    const link = screen.getByRole("link", { name: "Row" });
    expect(link).toHaveAttribute("href", "/search?q=bill&open=t1");
    expect(link).not.toHaveAttribute("aria-current");
  });

  it("marks the opened row", () => {
    nav.search = "q=bill&open=t1";
    render(<ThreadRowLink threadId="t1" unread>Row</ThreadRowLink>);
    const link = screen.getByRole("link", { name: "Row" });
    expect(link).toHaveAttribute("aria-current", "true");
    expect(link).toHaveAttribute("data-unread", "true");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @replywise/web test -- src/components/inbox/thread-row-link.test.tsx`
Expected: FAIL, the module is missing.

- [ ] **Step 3: Implement the row link and the layout**

```tsx
// apps/web/src/components/inbox/thread-row-link.tsx
"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { OPEN_PARAM, openHref } from "@/lib/reading-pane";
import { cn } from "@/lib/utils";

/** A list row: opens the thread in the reading pane (`?open=<id>`, spec M9 §1). */
export function ThreadRowLink({
  threadId,
  unread,
  className,
  children,
}: {
  threadId: string;
  unread: boolean;
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = params.get(OPEN_PARAM) === threadId;
  return (
    <Link
      href={openHref(pathname, params.toString(), threadId)}
      scroll={false}
      data-unread={unread ? "true" : "false"}
      aria-current={active ? "true" : undefined}
      className={cn(className, active && "bg-muted")}
    >
      {children}
    </Link>
  );
}
```

```tsx
// apps/web/src/components/inbox/reading-pane.tsx
import type { ReactNode } from "react";
import { Suspense } from "react";
import { ReadingPaneProvider } from "@/components/inbox/reading-pane-context";
import { EmptyPane, PaneSkeleton, ThreadPane } from "@/components/inbox/thread-pane";
import { pickNeighbor } from "@/lib/reading-pane";
import { cn } from "@/lib/utils";

/** List pages: narrow below lg, full height with two scrolling columns from lg (spec M9 §1). */
export const LIST_PAGE_CLASS =
  "mx-auto w-full max-w-4xl lg:flex lg:h-dvh lg:max-w-none lg:flex-col";

/**
 * List on the left, opened thread on the right. Below lg only one column shows: the list, or the
 * pane when a thread is open (CSS only, so server and client render the same markup).
 */
export function ReadingPane({
  list,
  openId,
  rowIds,
}: {
  list: ReactNode;
  openId: string | null;
  rowIds: readonly string[];
}) {
  return (
    <ReadingPaneProvider>
      <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(20rem,2fr)_3fr]">
        <section
          aria-label="Threads"
          className={cn(
            "min-w-0 lg:overflow-y-auto lg:border-r lg:border-border",
            openId && "hidden lg:block",
          )}
        >
          {list}
        </section>
        <section
          aria-label="Reading pane"
          className={cn("min-w-0 lg:overflow-y-auto", !openId && "hidden lg:block")}
        >
          {openId ? (
            <Suspense key={openId} fallback={<PaneSkeleton />}>
              <ThreadPane threadId={openId} nextId={pickNeighbor(rowIds, openId)} />
            </Suspense>
          ) : (
            <EmptyPane />
          )}
        </section>
      </div>
    </ReadingPaneProvider>
  );
}
```

- [ ] **Step 4: Wire `ThreadList` and `ThreadRows`**

In `thread-list.tsx`:
- import `ReadingPane` from `@/components/inbox/reading-pane` and `ThreadRowLink` from `@/components/inbox/thread-row-link`, and remove the now-unused `Link` import only if nothing else uses it (the empty states still do, so keep it);
- change the signature to `export async function ThreadList({ view, openId = null }: { view: ThreadListView; openId?: string | null })`;
- turn the existing empty-state chain into a value, so the empty state still shows full width without `open`:

```tsx
  const threads = await loadThreads(db, user.id, view);
  if (threads.length === 0) {
    const emptyState = renderEmptyState(view, mailboxes);
    return openId ? <ReadingPane list={emptyState} openId={openId} rowIds={[]} /> : emptyState;
  }
  const now = new Date();
  return (
    <ReadingPane
      list={<ThreadRows threads={threads} mailboxes={mailboxes} now={now} />}
      openId={openId}
      rowIds={threads.map((thread) => thread.id)}
    />
  );
```

with a new module-level helper holding the **unchanged** empty branches moved out of `ThreadList`:

```tsx
/** The list's empty copy (unchanged from M8): view-specific, else the inbox sync states. */
function renderEmptyState(view: ThreadListView, mailboxes: MailAccountSummary[]) {
  const empty = emptyView(view);
  if (empty) return <EmptyInbox title={empty.title} description={empty.description} />;
  const state = emptyInboxState(mailboxes);
  if (state === "syncing") {
    return (
      <EmptyInbox
        title="Syncing your inbox…"
        description="Replywise is bringing in the last 30 days of mail. This usually takes a few minutes."
      />
    );
  }
  if (state === "needs_attention") {
    return (
      <EmptyInbox
        title="Your mailbox needs attention"
        description="Replywise can't sync right now. Check Settings → Mailboxes."
        action={
          <Button asChild size="sm">
            <Link href="/settings/mailboxes">Open mailboxes</Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyInbox
      title="You're all caught up"
      description="There is nothing in your inbox right now."
    />
  );
}
```

The "No mailboxes connected" early return stays as it is.

In `ThreadRows`, replace `<Link href={`/thread/${thread.id}`} data-unread={…} className={cn(…)}>…</Link>` with `<ThreadRowLink threadId={thread.id} unread={thread.isUnread} className={cn(…same classes…)}>…same children…</ThreadRowLink>`.

- [ ] **Step 5: Update the list pages**

Every list page uses `LIST_PAGE_CLASS` on its wrapper instead of `mx-auto w-full max-w-4xl`, and reads `open` inside its Suspense boundary.

`inbox/page.tsx`:

```tsx
import { Suspense } from "react";
import { AiStatusBanner } from "@/components/inbox/ai-status-banner";
import { LIST_PAGE_CLASS } from "@/components/inbox/reading-pane";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadList, ThreadListSkeleton } from "@/components/inbox/thread-list";
import { parseOpenParam } from "@/lib/reading-pane";

export const metadata = { title: "All mail" };

async function InboxContent({ searchParams }: { searchParams: PageProps<"/inbox">["searchParams"] }) {
  const openId = parseOpenParam((await searchParams).open);
  return <ThreadList view={{ kind: "inbox" }} openId={openId} />;
}

export default function InboxPage({ searchParams }: PageProps<"/inbox">) {
  return (
    <div className={LIST_PAGE_CLASS}>
      <h1 className="sr-only">All mail</h1>
      <SearchBox />
      <Suspense fallback={null}>
        <AiStatusBanner />
      </Suspense>
      <Suspense fallback={<ThreadListSkeleton />}>
        <InboxContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
```

`inbox/[category]/page.tsx`: keep `generateStaticParams` and `generateMetadata`. Change the default export to take `{ params, searchParams }: PageProps<"/inbox/[category]">`, use `LIST_PAGE_CLASS`, and render inside the existing Suspense:

```tsx
async function CategoryContent({
  category,
  searchParams,
}: {
  category: InboxCategory;
  searchParams: PageProps<"/inbox/[category]">["searchParams"];
}) {
  const openId = parseOpenParam((await searchParams).open);
  return <ThreadList view={{ kind: "inbox", category }} openId={openId} />;
}
```

Use `<CategoryContent category={category} searchParams={searchParams} />` in place of `<ThreadList view={{ kind: "inbox", category }} />`, and import `type InboxCategory` from `@replywise/core`.

`sent/page.tsx`: same as inbox, with `SentContent` rendering `<ThreadList view={{ kind: "sent" }} openId={openId} />` and no `AiStatusBanner`.

`other/page.tsx`: in `OtherContent`, read both values: `const params = await searchParams; const raw = params.tab; … const openId = parseOpenParam(params.open);`, and render `<ThreadList view={{ kind: "other", tab }} openId={openId} />`. Wrapper uses `LIST_PAGE_CLASS`.

`search/page.tsx`: in `SearchContent`, read `const params = await searchParams; const raw = params.q;` and `const openId = parseOpenParam(params.open);`. Replace the returned fragment with:

```tsx
  const list = (
    <>
      {results.length === 0 ? (
        <EmptyInbox
          title="No matches in Replywise"
          description="Replywise searches subjects, senders and previews of synced mail. Try searching all of Gmail below."
        />
      ) : (
        <ThreadRows threads={results} mailboxes={mailboxes} now={new Date()} />
      )}
      {gmail.length > 0 ? <GmailSearch key={q} q={q} mailboxes={gmail} /> : null}
    </>
  );
  return (
    <>
      <SearchBox defaultValue={q} />
      {searchable ? (
        <ReadingPane list={list} openId={openId} rowIds={results.map((thread) => thread.id)} />
      ) : (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-6">
          Type at least 2 characters to search subjects, senders and previews.
        </p>
      )}
    </>
  );
```

Import `ReadingPane` and `LIST_PAGE_CLASS` from `@/components/inbox/reading-pane` and `parseOpenParam` from `@/lib/reading-pane`; the wrapper uses `LIST_PAGE_CLASS`.

- [ ] **Step 6: Run tests, typecheck, lint and build**

Run: `pnpm --filter @replywise/web test`, then `pnpm --filter @replywise/web typecheck`, then `pnpm lint`, then `pnpm --filter @replywise/web build`
Expected: all PASS. The build may be killed below about 2 GB of free RAM. If so, wait and retry once, and report it if it still fails.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/inbox/reading-pane.tsx apps/web/src/components/inbox/thread-row-link.tsx apps/web/src/components/inbox/thread-row-link.test.tsx apps/web/src/components/inbox/thread-list.tsx "apps/web/src/app/(app)/inbox/page.tsx" "apps/web/src/app/(app)/inbox/[category]/page.tsx" "apps/web/src/app/(app)/other/page.tsx" "apps/web/src/app/(app)/sent/page.tsx" "apps/web/src/app/(app)/search/page.tsx"
git commit -m "feat(web): Outlook-style reading pane on list pages (?open=<id>)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: e2e coverage and decisions note

**Files:**
- Modify: `apps/web/e2e/inbox.spec.ts` (the "Hello from Ada" test)
- Modify: `apps/web/e2e/security.spec.ts` (the row click near line 90)
- Modify: `apps/web/e2e/trash.spec.ts` (add a pane test)
- Create: `apps/web/e2e/reading-pane.spec.ts`
- Modify: `apps/web/e2e/send.spec.ts` (placeholder test)
- Modify: `apps/web/playwright.config.ts` (run `reading-pane.spec.ts` in the mobile project too)
- Modify: `docs/superpowers/notes/2026-11-16-m2-followups.md` (M9 decisions)

e2e cannot run in this worktree. Write the tests carefully and rely on PR CI. Run `pnpm lint` and `pnpm --filter @replywise/web typecheck`; the tsconfig includes `e2e` if CI typechecks it.

- [ ] **Step 1: Update existing e2e for the new row URL**

In `inbox.spec.ts`, replace `await expect(page).toHaveURL(/\/thread\/[0-9a-f-]{36}$/);` with:

```ts
  await expect(page).toHaveURL(/\/inbox\?open=[0-9a-f-]{36}$/);
```

In `security.spec.ts`, replace `await expect(page).toHaveURL(new RegExp(`/thread/${threadId}$`));` with:

```ts
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${threadId}$`));
```

`trash.spec.ts`'s first test still holds: deleting the only thread from the pane leaves `/inbox`.

- [ ] **Step 2: Add the pane Delete test to `trash.spec.ts`**

```ts
test("Delete in the reading pane opens the next thread", async ({ page }) => {
  const email = await signUp(page);
  const ids = await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    const first = await seed.thread(box, {
      subject: "Pane newest",
      snippet: "one",
      text: "One",
      providerThreadId: "gm-pane-1",
      at: new Date(Date.now() - 60_000),
    });
    const second = await seed.thread(box, {
      subject: "Pane older",
      snippet: "two",
      text: "Two",
      providerThreadId: "gm-pane-2",
      at: new Date(Date.now() - 120_000),
    });
    return { first, second };
  });
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  const pane = page.getByRole("region", { name: "Reading pane" });
  await expect(pane.getByText("Select an email to read")).toBeVisible();

  await threads.getByRole("link", { name: /Pane newest/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${ids.first}$`));
  await expect(pane.getByRole("heading", { name: "Pane newest" })).toBeVisible();
  await expect(threads.getByRole("link", { name: /Pane newest/ })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await pane.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${ids.second}$`));
  await expect(pane.getByRole("heading", { name: "Pane older" })).toBeVisible();
  await expect.poll(() => fake.trashed).toEqual(["gm-pane-1"]);
});
```

Note: `<section aria-label>` has the implicit role `region`.

- [ ] **Step 3: Create `reading-pane.spec.ts`**

```ts
import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";
import { withSeed } from "./seed";

async function seedTwo(page: import("@playwright/test").Page) {
  const email = await signUp(page);
  return withSeed(async (seed) => {
    const box = await seed.mailbox(email, { lastSyncedAt: new Date() });
    const a = await seed.thread(box, {
      subject: "Alpha thread",
      snippet: "a",
      text: "Alpha body",
      at: new Date(Date.now() - 60_000),
    });
    const b = await seed.thread(box, {
      subject: "Beta thread",
      snippet: "b",
      text: "Beta body",
      at: new Date(Date.now() - 120_000),
    });
    return { a, b };
  });
}

test("the reading pane switches threads and survives a reload", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  const { a, b } = await seedTwo(page);
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  const pane = page.getByRole("region", { name: "Reading pane" });

  await threads.getByRole("link", { name: /Alpha thread/ }).click();
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await threads.getByRole("link", { name: /Beta thread/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${b}$`));
  await expect(pane.getByRole("heading", { name: "Beta thread" })).toBeVisible();
  await expect(threads).toBeVisible();

  await page.reload();
  await expect(pane.getByRole("heading", { name: "Beta thread" })).toBeVisible();
  await page.goto(`/inbox?open=${a}`);
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await page.goto("/inbox?open=00000000-0000-4000-8000-000000000000");
  await expect(pane.getByRole("heading", { name: "This email could not be found" })).toBeVisible();
  await expect(threads.getByRole("link", { name: /Alpha thread/ })).toBeVisible();
});

test("on a phone the pane replaces the list and Back returns to it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile layout");
  await seedTwo(page);
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  await threads.getByRole("link", { name: /Alpha thread/ }).click();
  const pane = page.getByRole("region", { name: "Reading pane" });
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await expect(threads).toBeHidden();
  await pane.getByRole("link", { name: "← Back" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(threads.getByRole("link", { name: /Alpha thread/ })).toBeVisible();
});
```

In `playwright.config.ts`, change the mobile project's `testMatch: /responsive\.spec\.ts/` to `testMatch: /(responsive|reading-pane)\.spec\.ts/`.

- [ ] **Step 4: Add the placeholder e2e to `send.spec.ts`**

```ts
test("a draft with [placeholders] cannot be sent until they are filled in", async ({ page }) => {
  const { email, threadId } = await setup(page);
  await withSeed((seed) =>
    seed.draft(email, threadId, { status: "generated", body: "Hi Ada,\n\nSigned by [date]." }),
  );
  await page.goto(`/thread/${threadId}`);
  const composer = page.getByRole("region", { name: "Reply" });
  await expect(composer.getByText("1 field to fill in: [date]")).toBeVisible();
  await expect(composer.getByRole("button", { name: "Send…" })).toBeDisabled();
  await expect(composer.getByText("Fill in [date] before sending")).toBeVisible();

  await composer.getByRole("textbox", { name: "Reply draft" }).fill("Hi Ada,\n\nSigned by Friday.");
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.ok());
  await composer.getByRole("button", { name: "Save edits" }).click();
  await saved;
  await page.reload();
  const reloaded = page.getByRole("region", { name: "Reply" });
  await reloaded.getByRole("button", { name: "Send…" }).click();
  await expect(page.getByRole("alertdialog").getByRole("button", { name: "Send now" })).toBeVisible();
});
```

- [ ] **Step 5: Decisions note**

Append to `docs/superpowers/notes/2026-11-16-m2-followups.md`:

```markdown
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
```

- [ ] **Step 6: Lint and typecheck**

Run: `pnpm lint` and `pnpm --filter @replywise/web typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/e2e apps/web/playwright.config.ts docs/superpowers/notes/2026-11-16-m2-followups.md
git commit -m "test(e2e): reading pane, pane Delete and placeholder send block; M9 decisions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
