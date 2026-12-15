import type { ReactNode } from "react";
import { Eyebrow } from "./eyebrow";

/** The page's h1 with optional eyebrow, back link and actions. */
export function PageHeader({
  title,
  eyebrow,
  actions,
  back,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3">
      {back}
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <h1 className="text-title">{title}</h1>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
