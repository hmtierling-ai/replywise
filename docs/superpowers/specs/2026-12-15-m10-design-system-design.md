# M10 — Design system ("paper & ink")

**Status:** approved in brainstorm 2026-12-15 (user: options B / B / approach 1, parts 1–4 approved).
**Goal:** give Replywise its own visual identity and make every visual decision live in exactly one place,
so changing one element type changes every use of it, and future restyles are small edits.

## 0. Reference and direction

Reference: The Content Architecture (contentarchitecture.dev, Awwwards SOTD 2026-12-15). Observed:
warm paper background `#F1EEE7`, near-black ink `#232323`, Geist Sans 500 for large calm headings,
Geist Mono UPPERCASE for labels/nav/buttons/chips/metadata, a single small orange accent, thin and
dashed rules instead of shadowed cards, inverted (ink block) selected rows, lots of whitespace.

Direction chosen (B — identity adapted to a daily-use app):
- paper/ink palette with orange as the only accent, in light and dark;
- headings Geist Sans 500; mono uppercase for labels, metadata, chips, counters and buttons;
- 1px rules instead of shadowed cards;
- the receipt-style dashed borders and giant numerals only in special places (empty states,
  sign-in/sign-up). The thread list stays dense and scannable.

Everything must stay structured so changing this direction later is a token or variant edit.

Out of scope: marketing/landing page, new logo, animations/transitions, Figma, any layout or flow
change. Behavior, routes, copy and accessible names do not change.

## 1. Tokens — `apps/web/src/app/globals.css` (single source of values)

Three layers. Only layer 1 contains literal colors.

### 1.1 Primitives (hex, so the contrast test can parse them)

| Token | Value | Purpose |
|---|---|---|
| `--paper-50` | `#F8F6F1` | raised surfaces (pane, popover, inputs) |
| `--paper-100` | `#F1EEE7` | page background |
| `--paper-200` | `#E5E1D8` | hover, chips, secondary button |
| `--paper-300` | `#D3CEC3` | borders, rules |
| `--ink-900` | `#232323` | main text, primary button |
| `--ink-800` | `#2C2C2B` | dark-mode raised surface |
| `--ink-700` | `#3A3936` | dark-mode hover / border |
| `--ink-600` | `#5E5A53` | secondary text on paper |
| `--ink-400` | `#8F8A80` | icons, disabled text, dark-mode secondary text |
| `--orange-500` | `#F26B1D` | accent: unread dot, focus ring, active indicator |
| `--orange-700` | `#B84A0C` | orange used as text on paper |
| `--red-600` | `#C2372C` | errors, destructive |
| `--red-400` | `#E5675C` | errors/destructive in dark mode |
| `--amber-200` | `#F5D98B` | `[placeholder]` highlight (light) |
| `--amber-700` | `#7A5A0E` | `[placeholder]` highlight (dark) |

Exact values may be tuned during implementation only if the contrast test (§4.2) requires it;
any such change is recorded in the plan's ledger.

### 1.2 Semantic roles (the only color names screens use)

| Role | Light | Dark |
|---|---|---|
| `background` | paper-100 | ink-900 |
| `surface` | paper-50 | ink-800 |
| `foreground` | ink-900 | paper-100 |
| `muted-foreground` | ink-600 | ink-400 |
| `border` | paper-300 | ink-700 |
| `hover` | paper-200 | ink-700 |
| `primary` / `primary-foreground` | ink-900 / paper-100 | paper-100 / ink-900 |
| `accent` / `accent-foreground` (text) | orange-500 / orange-700 | orange-500 / orange-500 |
| `danger` | red-600 | red-400 |
| `highlight` | amber-200 | amber-700 |
| `focus-ring` | orange-500 | orange-500 |

The existing shadcn names (`card`, `popover`, `secondary`, `muted`, `accent`, `destructive`, `input`,
`ring`, `sidebar-*`, `chart-*`) are re-pointed at these roles, so untouched components inherit the
new look. Dark mode stays class-based (next-themes, `.dark`), toggle unchanged. The role mapping is
declared for `:root, .light` and for `.dark`, so a `.light` or `.dark` wrapper re-themes its subtree
(used by the design-system page, §3).

### 1.3 Text styles (Tailwind `@utility`, defined once)

| Utility | Spec | Use |
|---|---|---|
| `text-display` | Sans 500, 40px/44px, tracking -0.01em | empty states, sign-in/up |
| `text-title` | Sans 500, 22px/28px | page title, thread subject |
| `text-heading` | Sans 500, 15px/22px | section headings, sender in a row |
| `text-body` | Sans 400, 14px/22px | body text, snippets |
| `text-meta` | Sans 400, 13px/18px, `muted-foreground` | helper text, descriptions |
| `text-label` | Mono 500, 11px/16px, uppercase, tracking 0.06em | labels, buttons, chips, counters, times |

### 1.4 Shape

- `--radius: 0.375rem`; every other radius derives from it (existing calc chain).
- No shadows; separation by 1px `border` rules. Only menus and dialogs keep one subtle shadow token
  `--shadow-overlay`.
- Spacing: Tailwind's 4px scale (already single-sourced); no new spacing tokens.

## 2. Components (single source of shape)

### 2.1 Base — `components/ui` (shadcn, restyled; variants via `cva`)

| Component | Variants / API |
|---|---|
| `Button` | `variant`: `primary` (ink), `secondary` (paper-200), `ghost`, `danger`; `size`: `sm`, `md`, `icon`; label in `text-label` |
| `Chip` (renamed from `Badge`) | `variant`: `neutral`, `accent`, `outline`; `text-label` |
| `Input` | `surface` bg, 1px `border`, `focus-ring` |
| `Textarea` (new, shared) | same as Input; used by the reply draft editor and generate form |
| `Panel` (renamed from `Card`) | no shadow, 1px `border`, optional header slot rendering an `Eyebrow` |
| `AlertDialog`, `DropdownMenu`, `Sheet`, `Separator`, `Label` | inherit tokens; API unchanged |

Renames update every import; no aliases are kept.

### 2.2 Patterns — `components/patterns` (new)

| Pattern | Replaces |
|---|---|
| `Eyebrow` | mono uppercase section labels ("SUMMARY", "WHY") |
| `FieldError` | `text-sm text-destructive` (13 uses) |
| `FormField` | label + control + help + error; wires `aria-describedby` to help and error |
| `SectionHeader` | Settings blocks built from `border-t pt-6` + heading |
| `EmptyState` | `EmptyInbox`, `EmptyPane`, search no-results, "This email could not be found"; title in `text-display`, optional dashed frame (`framed`) |
| `Notice` | `ai-status-banner`, `ai-limit-alert`, mailbox `flash`; `tone`: `info`, `warning`, `danger` |
| `ListRow` | thread-row structure; states: default, unread (orange dot), open (inverted ink block), checked |
| `PageHeader` | page title + actions slot |

### 2.3 Component rules

- One file per component; variants are the API (`variant="danger"`, not classes).
- `className` is accepted for placement only (margin, grid, width, position) — never color or type.
- Components left unused after migration are deleted.

## 3. Where the specs live

### 3.1 `/design-system` page

- Route `apps/web/src/app/(app)/design-system/page.tsx`, behind sign-in like every `(app)` route.
  Linked from the footer of Settings ("Design system"). Not in the main nav.
- Sections: **Foundations** (every primitive and semantic color: token name, value read live from
  CSS variables via `getComputedStyle`, contrast vs its background; the six text styles; radius and
  spacing scales), **Components** (each base component in every variant, size and state: default,
  hover, focus, disabled, error), **Patterns** (each pattern with sample data, e.g. `ListRow` in all
  four states, one `Notice` per tone, `EmptyState` plain and framed).
- Every example renders side by side in a `.light` and a `.dark` column.
- English UI text, like the rest of the app.

### 3.2 `apps/web/DESIGN.md`

- Rules (screens use only semantic roles, text styles and components; `className` for placement).
- When to use each text style and variant (e.g. `danger` only for destructive actions; orange only
  for new / active / focus, never decorative).
- Change recipes, e.g. "change the accent: edit `--orange-500` and `--orange-700` in globals.css";
  "restyle every button: edit the variants in components/ui/button.tsx".
- Adding a pattern: when to extract one, and registering it on `/design-system`.

## 4. Migration, guard and tests

### 4.1 Migration order (the app works after each step)

1. Tokens (§1.1–1.2, 1.4) + shadcn re-pointing — the whole site takes the paper/ink/orange look.
2. Text styles (§1.3) + base components (§2.1).
3. Patterns (§2.2).
4. Screens by area: shell & nav; list & reading pane; thread & composer; Settings & Mailboxes;
   auth & search. Raw color/type classes become roles, text styles and components. No behavior change.
5. `/design-system` page + `DESIGN.md`.
6. Cleanup of unused styles/components.

### 4.2 Guard tests (Vitest, run in CI)

- **Style guard:** scans `apps/web/src/**/*.tsx` outside `components/ui`, `components/patterns`
  and test files; fails on Tailwind palette colors (`(bg|text|border|ring|fill|stroke)-(red|amber|…)-\d+`),
  arbitrary colors (`-[#…]`, `-[rgb(…)]`, `-[oklch(…)]`), and raw font sizes (`text-(xs|sm|base|lg|xl|\dxl)`).
  The failure message names the replacement (e.g. "use text-meta"). Legitimate exceptions
  (e.g. the received-email iframe) are an explicit allow-list inside the test, each with a reason.
- **Contrast test:** parses the primitives and the light/dark role mapping from `globals.css` and
  asserts WCAG AA: ≥ 4.5:1 for `foreground`, `muted-foreground`, `primary-foreground` on `primary`,
  `accent-foreground` and `danger` on `background` and `surface`; ≥ 3:1 for `focus-ring` and
  `accent` (graphical) on `background`.

### 4.3 Tests

- Existing unit and e2e tests keep passing unchanged; accessible names do not change (uppercase is
  CSS `text-transform`).
- New components/patterns get unit tests for variants and accessibility (e.g. `FormField` wires
  `aria-describedby`; `Notice` uses `role="status"` / `role="alert"` by tone; `ListRow` exposes
  `aria-current` when open).
- e2e smoke: `/design-system` loads (Desktop and Pixel 7) with the three section headings.
- Manual: the user's real test decides the final look.

## 5. Notes

- Branch `m10-design-system` starts from main 36dd357; `fix/m9-pane-overflow` (PR pending) touches
  `reading-pane.tsx` class strings — rebase onto main after it merges, before step 4.
