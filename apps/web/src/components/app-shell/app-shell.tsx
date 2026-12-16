import type { ThreadViewCounts } from "@replywise/db";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { MobileNav } from "./mobile-nav";
import { SidebarContent } from "./sidebar-content";

export function AppShell({
  children,
  accountSlot,
  counts,
}: {
  children: ReactNode;
  accountSlot?: ReactNode;
  counts?: Promise<ThreadViewCounts | null>;
}) {
  const countsProp = counts ? { counts } : {};
  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-foreground md:flex">
        <SidebarContent accountSlot={accountSlot} {...countsProp} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center gap-2 border-b border-border px-3 md:hidden">
          <MobileNav accountSlot={accountSlot} {...countsProp} />
          <BrandMark />
        </header>
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
