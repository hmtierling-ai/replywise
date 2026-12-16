"use client";

import type { ThreadViewCounts } from "@replywise/db";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { use } from "react";
import { cn } from "@/lib/utils";
import { isActive, type NavItem, navCount } from "./nav-items";

interface NavLinksProps {
  items: NavItem[];
  label: string;
  /** Index style: 01, 02… before each label (decorative, not part of the link name). */
  numbered?: boolean;
  onNavigate?: () => void;
}

/** Pure view; `pathname: null` renders without an active item (Suspense fallback). */
export function NavLinksView({
  items,
  label,
  numbered = false,
  onNavigate,
  pathname,
  counts,
}: NavLinksProps & { pathname: string | null; counts?: ThreadViewCounts | null }) {
  return (
    <nav aria-label={label} className="flex flex-col gap-px">
      {items.map((item, index) => {
        const active = pathname !== null && isActive(pathname, item.href);
        const count = navCount(counts, item.countKey);
        const quiet = active ? "text-primary-foreground/70" : "text-muted-foreground";
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-baseline gap-2.5 rounded-sm px-2.5 py-1.5 text-body",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              active ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-hover",
            )}
          >
            {numbered ? (
              <span aria-hidden className={cn("w-5 shrink-0 text-label tabular-nums", quiet)}>
                {String(index + 1).padStart(2, "0")}
              </span>
            ) : null}
            <span className="truncate">{item.label}</span>
            {count ? (
              <>
                <span
                  aria-hidden
                  data-slot="leader"
                  className={cn(
                    "min-w-3 flex-1 border-b border-dotted",
                    active ? "border-primary-foreground/40" : "border-muted-foreground/50",
                  )}
                />
                <span aria-hidden className={cn("shrink-0 text-label tabular-nums", quiet)}>
                  {count > 99 ? "99+" : count}
                </span>
                <span className="sr-only">{`, ${count} ${count === 1 ? "thread" : "threads"}`}</span>
              </>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Reads the current path (and the counts promise). Must render inside <Suspense>. */
export function NavLinks({
  counts,
  ...props
}: NavLinksProps & { counts?: Promise<ThreadViewCounts | null> }) {
  const pathname = usePathname();
  const resolved = counts ? use(counts) : null;
  return <NavLinksView {...props} counts={resolved} pathname={pathname} />;
}
