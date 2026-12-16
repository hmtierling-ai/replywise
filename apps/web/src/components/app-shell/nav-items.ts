import { CATEGORY_META, INBOX_CATEGORIES, type InboxCategory } from "@replywise/core";
import type { ThreadViewCounts } from "@replywise/db";

export type NavCountKey = "inbox" | "other" | InboxCategory;

export interface NavItem {
  href: string;
  label: string;
  countKey?: NavCountKey;
}

export function buildNavItems(): NavItem[] {
  return [
    { href: "/inbox", label: "All mail", countKey: "inbox" },
    ...INBOX_CATEGORIES.map((category) => ({
      href: `/inbox/${CATEGORY_META[category].slug}`,
      label: CATEGORY_META[category].label,
      countKey: category,
    })),
    { href: "/other", label: "Other", countKey: "other" },
    { href: "/sent", label: "Sent" },
  ];
}

export function navCount(
  counts: ThreadViewCounts | null | undefined,
  key: NavCountKey | undefined,
): number | null {
  if (!counts || !key) return null;
  if (key === "inbox") return counts.inbox;
  if (key === "other") return counts.other;
  return counts.categories[key];
}

export const SETTINGS_NAV_ITEM: NavItem = {
  href: "/settings",
  label: "Settings",
};

export function isActive(pathname: string, href: string): boolean {
  if (href === "/inbox") return pathname === "/inbox";
  return pathname === href || pathname.startsWith(`${href}/`);
}
