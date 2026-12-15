import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Empty lists, empty pane, not-found (spec M10 §2.2). `framed` = receipt-style dashed frame. */
export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
  headingAs: Heading = "h2",
  framed = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
  headingAs?: "h1" | "h2" | "h3";
  framed?: boolean;
}) {
  return (
    <div
      data-framed={framed ? "" : undefined}
      className={cn(
        "mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center",
        framed && "my-12 rounded-lg border border-dashed border-border py-16",
      )}
    >
      <Icon className="size-5 text-muted-foreground" aria-hidden />
      <Heading className={framed ? "text-display" : "text-title"}>{title}</Heading>
      {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
