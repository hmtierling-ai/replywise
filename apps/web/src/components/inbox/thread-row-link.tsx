"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";
import { ListRow, listRowFrameClass } from "@/components/patterns/list-row";
import { OPEN_PARAM, openHref } from "@/lib/reading-pane";
import { cn } from "@/lib/utils";

/** Row content, minus the open state this link derives from the URL. Only data and elements: a
 * server component renders this client component, so no functions may cross (no render props). */
export type ThreadRowContent = Omit<ComponentProps<typeof ListRow>, "open" | "unread">;

/** A list row: opens the thread in the reading pane (`?open=<id>`, spec M9 §1). */
export function ThreadRowLink({
  threadId,
  unread,
  className,
  row,
}: {
  threadId: string;
  unread: boolean;
  className?: string;
  row: ThreadRowContent;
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
      <ListRow {...row} open={active} unread={unread} />
    </Link>
  );
}
