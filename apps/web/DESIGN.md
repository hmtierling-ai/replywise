# Replywise design system

Live reference: sign in and open `/design-system` (linked from Settings). It shows every token, component and pattern in light and dark side by side.

## Layers

1. **Primitives** - raw palette (`--paper-*`, `--ink-*`, `--orange-*`, `--red-*`, `--amber-*`) in the `/* primitives */` block of `src/app/globals.css`. Names listed in `src/lib/design-tokens.ts`.
2. **Roles** - meaning-based colors (`background`, `surface`, `foreground`, `muted-foreground`, `border`, `hover`, `primary`, `accent`, `danger`, `highlight`, `focus-ring`, ...) that point at primitives. Defined twice in `globals.css`: `/* roles: light */` and `/* roles: dark */`, and exposed to Tailwind through `@theme inline`.
3. **Text styles** - six `@utility` classes at the end of `globals.css`.
4. **Components** - `src/components/ui` (Button, Chip, Input, Textarea, Panel, plus shadcn primitives).
5. **Patterns** - `src/components/patterns/<name>` (Eyebrow, FieldError, FormField, SectionHeader, Notice, PageHeader, EmptyState, ListRow).

## Rules

- Color only through roles (`bg-surface`, `text-muted-foreground`, `border-border`, ...). No Tailwind palette colors (`bg-red-500`), no arbitrary colors (`bg-[#fff]`).
- Type only through the six text styles. No `text-xs`, `text-sm`, ...
- No `dark:` color variants: roles already switch in dark mode.
- `className` on a component is for placement (margin, width, flex); never to restyle it. Merge classes with `cn` from `@/lib/utils`.
- `src/lib/style-guard.test.ts` enforces this on every screen. A file may be exempted in `ALLOWED` only with a written reason.

## Text styles

| Class | Spec | Use |
| --- | --- | --- |
| `text-display` | sans 40/44, medium | empty-state headline |
| `text-title` | sans 22/28, medium | page and panel titles |
| `text-heading` | sans 15/22, medium | section headings |
| `text-body` | sans 14/22 | running text, controls |
| `text-meta` | sans 13/18 | helper text: `text-meta text-muted-foreground` |
| `text-label` | mono 11/16, uppercase | short metadata: times, counts, status |


## Color use

- Orange (`accent`, `focus-ring`) only means new, active or focus: unread dot, focus ring, Urgent chip, warning notice icon. Never decorative.
- `danger` only for errors and destructive actions.
- `highlight` only for draft placeholders.

## Components and patterns

- **Button** - `primary` (main action), `secondary`, `ghost` (low emphasis), `danger` (destructive); sizes `sm`, `md`, `icon`.
- **Navigation** (`components/app-shell/nav-links.tsx`) - an editorial index, no icons: mono numbers 01-08 (decorative, `aria-hidden`), a dotted leader to the count, and the current view inverted (`bg-primary`) like the open thread row. The brand is `BrandMark` (`components/brand-mark.tsx`), used by the sidebar, the mobile header and the auth pages.
- **Chip** - `neutral`, `accent` (needs attention), `outline`, `danger`; short status tags.
- **Input / Textarea** - form controls; `aria-invalid` shows the error border.
- **Panel** (+ Header/Body/Footer) - a bordered surface with optional eyebrow, title and actions.
- **Eyebrow** - mono uppercase section label.
- **FieldError** - inline form error (`role="alert"`).
- **FormField** - label, control, help and error with `aria-describedby` wired.
- **SectionHeader** - heading, description and action opening a section.
- **Notice** - inline `info`, `warning` or `danger` message.
- **PageHeader** - the page's h1 with eyebrow, back link and actions. Not on the showcase page (one h1 per page).
- **EmptyState** - empty lists and panes; `framed` for the receipt-style frame.
- **ListRow** - thread row content: default, unread, open (inverted).

## Change recipes

- **Accent color**: edit `--orange-*` in the primitives block of `globals.css`.
- **Paper / ink tones**: edit `--paper-*` / `--ink-*` there.
- **A role**: change which primitive it points to in the roles blocks. Every component using that role re-colors at once.
- **A text style**: edit its `@utility` block in `globals.css`.
- **Corner radius**: `--radius` in `globals.css`.
- **Every button**: the variants in `src/components/ui/button.tsx`.
- **Dark mode**: the `/* roles: dark */` block.
- **Fonts**: load them with `next/font` in `src/app/layout.tsx`, then point `--font-sans` / `--font-mono` in the `@theme` block of `globals.css` at the font variables.

After any color change run `pnpm --filter @replywise/web exec vitest run src/app/globals.contrast.test.ts src/lib/contrast.test.ts` (`globals.contrast.test.ts` checks the WCAG AA pairs in light and dark; `contrast.test.ts` checks the ratio math), then check `/design-system`.

## Adding a pattern

Extract a pattern when a structure repeats 3+ times. Put it in `src/components/patterns/<name>.tsx`, add a test, and add an entry to the showcase (`src/components/design-system/showcase.tsx`).
