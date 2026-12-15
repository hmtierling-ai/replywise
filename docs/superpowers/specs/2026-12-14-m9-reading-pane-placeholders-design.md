# M9 — Reading pane and draft placeholders

Date: 2026-12-14
Status: approved in brainstorming, awaiting written-spec review

## Goal

Two usability improvements requested after the first week in production:

1. **Reading pane (Outlook style):** on wide screens the thread list stays on the left and the opened thread shows on the right, so the user can move between emails without leaving the list.
2. **Draft placeholders:** text the AI leaves in square brackets (for example `[date]`) is highlighted in the reply editor, and the reply cannot be sent until every placeholder is filled in.

## Decisions (user)

| Topic | Decision |
|---|---|
| Reading pane | Always on for wide screens; no setting to turn it off |
| Nothing selected | Right pane shows "Select an email to read"; nothing opens automatically |
| After Delete of the open thread | Open the next thread in the list (else the previous one; else the empty pane) |
| Placeholders at send time | Block sending until every placeholder is filled in |
| Language of new messages | English, like the rest of the UI |
| Approach | The opened thread is part of the list URL: `?open=<threadId>` |

## Section 1 — Reading pane

### URL and routing

- The list pages carry the opened thread as a search parameter: `/inbox?open=<id>`, `/inbox/<category>?open=<id>`, `/other?open=<id>`, `/sent?open=<id>`, `/search?q=<q>&open=<id>`. Back/forward, reload and copied links keep the opened thread.
- Every other search parameter on the page is kept when `open` changes, so search keeps its `q`.
- `/thread/<id>` stays as it is: a full-page thread for old links. It is not linked from the lists any more.
- Gmail-wide search results (the `GmailSearch` block on `/search`) are not synced threads, so they keep their current behavior.

### Layout

- **Wide screens (`lg`, 1024 px and up):** the list page uses two columns, which scroll independently: the list on the left (about 40%, with a minimum width so rows stay readable), the pane on the right. The page drops its `max-w-4xl` limit while in two columns.
- **Narrow screens:** one column, decided by CSS only (no JavaScript media query, so the server and the browser render the same thing).
  - Without `open`, the list shows as today.
  - With `open`, only the pane shows, with a "← Back" link that removes `open`.
- The row of the opened thread is highlighted and marked `aria-current="true"`.
- With no `open`, the pane shows "Select an email to read". Nothing is opened, summarized or generated automatically.

### Pane content

- The data loading of `thread/[id]/page.tsx` moves into one shared server component, `ThreadPanel({ threadId })`. The full page and the pane both use it, so they show the same thing and run the same checks: `requireUser`, UUID check, ownership through `loadThreadForUser`.
- `ThreadView` gets a `variant` prop: `"page"` (today) or `"pane"`. The `"pane"` variant:
  - drops the "← All mail" link and the page width limit;
  - keeps the heading, Open in Gmail, Delete, insight, summary, messages and reply composer.
- An invalid id, or a thread that is not the user's, shows "This email could not be found" inside the pane. The list stays usable, and this is not a 404 page.
- The pane renders in its own Suspense boundary with a skeleton, so the list never waits for the thread.
- Pending-state polling (`PendingRefresher`) keeps working; its `router.refresh()` re-renders the list too, which is acceptable.

### Delete from the pane

- After a successful Delete of the open thread, the pane navigates to `?open=<next>`. `<next>` is the row after the open one in the list as rendered, else the row before it; with neither, `open` is removed. The "Moved to Trash — Undo" toast behaves as today.
- The list page computes the neighbours server-side from the same rows it renders and passes them to the pane. No client-side DOM reading.
- **Keyboard `#`:** when one or more rows are checked, `#` deletes the checked rows (today's list behavior). When none is checked, `#` deletes the open thread. Never both.
- On the full `/thread/<id>` page, Delete keeps today's behavior: back to the last list.

### Testing

- **Unit:**
  - the neighbour picker (middle, first, last, only row, id not in the list);
  - building the `?open` link while keeping other parameters.
- **Component:**
  - the `#` precedence (checked rows win);
  - the pane's not-found state.
- **e2e (wide viewport):**
  - open a thread, check the URL and the highlighted row;
  - open a second thread;
  - delete it and see the next one open;
  - reload and keep the open thread.
- **e2e (narrow viewport):** opening a row shows only the pane, and Back returns to the list.
- **Existing e2e:** tests that click a row and expect `/thread/<id>` are updated to the `?open` URL.

## Section 2 — Draft placeholders

### What counts as a placeholder

`findPlaceholders(text): string[]` in `@replywise/core` returns the placeholders in order of appearance. A placeholder is:

- `[`, then 1–40 characters with no `[`, `]` or line break, then `]`;
- not all whitespace, so `[ ]` is not a placeholder.

The same function is used by the editor, the send dialog and the server.

### Highlight in the editor

- The reply editor stays the same `<textarea>`, so typing, paste, undo, spellcheck and accessibility are unchanged.
- A mirror layer sits behind it, with `aria-hidden` and the same text, font, padding, wrapping and scroll position. Each placeholder gets an amber background that works in light and dark themes. The textarea background is transparent, so the highlight shows through.
- Below the editor, a hint lists what is left, for example: "2 fields to fill in: [date], [client name]". It updates while typing and disappears when none is left.
- The textarea gets `aria-describedby` pointing to the hint.

### Blocking the send

- **Send button:** disabled while the editor text has a placeholder, with the hint "Fill in [date] before sending" (it lists every placeholder left).
- **Confirmation dialog:** if the saved body still has a placeholder, the dialog shows the same message instead of the preview, without the "Send now" button. This is the same pattern as today's "unsaved edits" state.
- **Server:** `scheduleSendAction` runs `findPlaceholders` on the decrypted stored body before scheduling. If any is left, it returns a new error code, `placeholders_left`, whose message is "Fill in the bracketed fields before sending." This covers stale tabs and direct calls.
- **Gmail drafts:** saving the draft to Gmail is still allowed, because it does not send anything.
- **Signature:** the owner's signature is added after the check and is never checked.

### Testing

- **Unit:** `findPlaceholders`:
  - a single placeholder, several, and the same one repeated;
  - `[]`, `[ ]`, more than 40 characters, a line break inside, nested brackets;
  - text with no brackets.
- **Server:** `scheduleSendAction` returns `placeholders_left` and does not schedule when the stored body has `[date]`.
- **Component:**
  - the hint text, and the Send button disabled and then enabled after editing;
  - the dialog message.
- **e2e:** a draft with `[date]` cannot be sent; after replacing it and saving, the send dialog offers "Send now".

## Out of scope

- A setting to turn the reading pane off.
- A resizable divider.
- Keyboard navigation between rows (j/k).
- Changing the AI draft prompt: it already asks for placeholders like `[date]`.
- Placeholders in Gmail-saved drafts and in the sent signature.
