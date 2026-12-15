"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { listRowFrameClass } from "@/components/patterns/list-row";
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
  children: (open: boolean) => ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const active = params.get(OPEN_PARAM) === threadId;
  return (
    <Link
      href={openHref(pathname, params.toString(), threadId)}
      data-unread={unread ? "true" : "false"}
      aria-current={active ? "true" : undefined}
      className={cn(className, listRowFrameClass({ open: active }))}
    >
      {children(active)}
    </Link>
  );
}
