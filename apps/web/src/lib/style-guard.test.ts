import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Keeps screens on the design system (spec M10 §4.2): no Tailwind palette colors, arbitrary
 * colors, raw font sizes or dark: color variants outside components/ui and components/patterns.
 */
const SRC = path.resolve(import.meta.dirname, "..");

const RULES: { pattern: RegExp; fix: string }[] = [
  {
    pattern:
      /\b(?:bg|text|border|ring|fill|stroke|outline|decoration|divide)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/g,
    fix: "use a role color (bg-highlight, text-danger, text-accent-foreground, …)",
  },
  { pattern: /-\[(?:#|rgb|oklch|hsl)[^\]]*\]/g, fix: "use a role color, not an arbitrary color" },
  {
    pattern: /\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g,
    fix: "use a text style: text-display, text-title, text-heading, text-body, text-meta or text-label",
  },
  {
    pattern: /\bdark:(?:bg|text|border|ring|fill|stroke|divide)-/g,
    fix: "roles already switch in dark mode; drop the dark: color variant",
  },
];

/** Files allowed to break the rules, each with a reason. */
const ALLOWED: Record<string, string> = {};

/** Not migrated yet (Tasks 6–10 remove entries; Task 11 deletes this set). */
const PENDING = new Set<string>([
  "app/(app)/search/page.tsx",
  "app/(app)/settings/ai/page.tsx",
  "app/(app)/settings/mailboxes/page.tsx",
  "app/(app)/settings/page.tsx",
  "app/(auth)/layout.tsx",
  "components/app-shell/app-shell.tsx",
  "components/app-shell/nav-links.tsx",
  "components/app-shell/sidebar-content.tsx",
  "components/app-shell/user-menu.tsx",
  "components/auth/auth-gates.tsx",
  "components/auth/sign-in-form.tsx",
  "components/auth/sign-up-form.tsx",
  "components/inbox/ai-status-banner.tsx",
  "components/inbox/empty-inbox.tsx",
  "components/inbox/other-tabs.tsx",
  "components/inbox/pane-back-link.tsx",
  "components/inbox/thread-list.tsx",
  "components/inbox/thread-pane.tsx",
  "components/mailboxes/connect-buttons.tsx",
  "components/mailboxes/flash.tsx",
  "components/mailboxes/mailbox-list.tsx",
  "components/search/gmail-search.tsx",
  "components/settings/ai-settings.tsx",
  "components/settings/writing-settings.tsx",
  "components/thread/ai-limit-alert.tsx",
  "components/thread/generate-form.tsx",
  "components/thread/insight-panel.tsx",
  "components/thread/placeholder-editor.tsx",
  "components/thread/reply-composer.tsx",
  "components/thread/send-controls.tsx",
  "components/thread/send-countdown.tsx",
  "components/thread/summary-panel.tsx",
  "components/thread/thread-view.tsx",
  "components/trash/delete-thread-button.tsx",
  "components/trash/thread-selection.tsx",
  "components/trash/trash-toast.tsx",
]);

function screens(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .filter((f) => !f.startsWith("components/ui/") && !f.startsWith("components/patterns/"));
}

function violations(file: string): string[] {
  const text = readFileSync(path.join(SRC, file), "utf8");
  return RULES.flatMap(({ pattern, fix }) =>
    [...text.matchAll(pattern)].map((m) => `${m[0]} → ${fix}`),
  );
}

describe("style guard", () => {
  it("screens use only roles, text styles and components", () => {
    const found = screens()
      .filter((f) => !(f in ALLOWED) && !PENDING.has(f))
      .flatMap((f) => violations(f).map((v) => `${f}: ${v}`));
    expect(found).toEqual([]);
  });

  it("PENDING lists only files that still need migrating", () => {
    const done = [...PENDING].filter((f) => violations(f).length === 0);
    expect(done, "migrated — remove from PENDING").toEqual([]);
  });

  it("patterns follow the same rules", () => {
    const dir = path.join(SRC, "components/patterns");
    if (!existsSync(dir)) return;
    const files = (readdirSync(dir, { recursive: true }) as string[])
      .map((f) => `components/patterns/${f.split(path.sep).join("/")}`)
      .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));
    expect(files.flatMap((f) => violations(f).map((v) => `${f}: ${v}`))).toEqual([]);
  });
});
