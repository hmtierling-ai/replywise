import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Frame colors of a row: inverted when open, hover tint otherwise. Used by the real row link and the showcase. */
export function listRowFrameClass({ open }: { open: boolean }): string {
  return open ? "bg-primary text-primary-foreground" : "hover:bg-hover";
}

/** Content of a thread row (spec M10 §2.2): default, unread, open (inverted) states. */
export function ListRow({
  open,
  unread,
  sender,
  subject,
  count,
  time,
  snippet,
  reason,
  chips,
}: {
  open: boolean;
  unread: boolean;
  sender: ReactNode;
  subject: ReactNode;
  count?: number;
  time: ReactNode;
  snippet?: ReactNode;
  reason?: ReactNode;
  chips?: ReactNode;
}) {
  const secondary = open ? "text-primary-foreground/70" : "text-muted-foreground";
  return (
    <>
      <div className="flex items-baseline gap-3">
        {unread ? (
          <span
            role="img"
            aria-label="Unread"
            className={cn(
              "size-2 shrink-0 rounded-full",
              open ? "bg-primary-foreground" : "bg-accent",
            )}
          />
        ) : null}
        <span className={cn("min-w-0 flex-1 truncate text-body", unread && "font-medium")}>
          {sender}
        </span>
        {chips ? (
          <span
            className={cn(
              "flex items-baseline gap-3",
              open &&
                "[&_[data-slot=chip]]:border-primary-foreground/40 [&_[data-slot=chip]]:bg-transparent [&_[data-slot=chip]]:text-primary-foreground",
            )}
          >
            {chips}
          </span>
        ) : null}
        <span className={cn("shrink-0 text-label", secondary)}>{time}</span>
      </div>
      <p className={cn("truncate text-body", unread && "font-medium")}>
        {subject}
        {count !== undefined && count > 1 ? (
          <span className={cn("ml-1.5 text-label", secondary)}>{count}</span>
        ) : null}
      </p>
      {snippet ? <p className={cn("truncate text-meta", secondary)}>{snippet}</p> : null}
      {reason ? (
        <p className={cn("truncate text-meta", secondary)}>
          <span className="sr-only">Why: </span>
          {reason}
        </p>
      ) : null}
    </>
  );
}
