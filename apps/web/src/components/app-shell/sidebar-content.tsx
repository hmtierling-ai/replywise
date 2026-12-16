"use client";

import type { ThreadViewCounts } from "@replywise/db";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { buildNavItems, SETTINGS_NAV_ITEM } from "./nav-items";
import { NavLinks, NavLinksView } from "./nav-links";

const PRIMARY = buildNavItems();
const SECONDARY = [SETTINGS_NAV_ITEM];

export function SidebarContent({
  accountSlot,
  onNavigate,
  counts,
}: {
  accountSlot?: ReactNode;
  onNavigate?: () => void;
  counts?: Promise<ThreadViewCounts | null>;
}) {
  return (
    <div className="flex h-full flex-col gap-6">
      <Link
        href="/inbox"
        onClick={onNavigate}
        className="rounded-sm px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <BrandMark />
      </Link>
      <Suspense
        fallback={<NavLinksView items={PRIMARY} label="Mailbox views" numbered pathname={null} />}
      >
        <NavLinks
          items={PRIMARY}
          label="Mailbox views"
          numbered
          onNavigate={onNavigate}
          {...(counts ? { counts } : {})}
        />
      </Suspense>
      <div className="mt-auto flex flex-col gap-2">
        <Suspense fallback={<NavLinksView items={SECONDARY} label="Account" pathname={null} />}>
          <NavLinks items={SECONDARY} label="Account" onNavigate={onNavigate} />
        </Suspense>
        <div className="flex items-center justify-between gap-2 border-t border-dashed border-border px-1 pt-3">
          <div className="min-w-0 flex-1">{accountSlot}</div>
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}
