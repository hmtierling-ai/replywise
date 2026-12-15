import type { ReactNode } from "react";

/** Heading + description (+ action) that opens a settings-style section. */
export function SectionHeader({
  id,
  title,
  description,
  as: Heading = "h2",
  action,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  as?: "h2" | "h3";
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <Heading id={id} className="text-heading">
          {title}
        </Heading>
        {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
