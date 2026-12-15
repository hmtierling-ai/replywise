import type { ReactNode } from "react";

/** A form or action error message; renders nothing without a message. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  if (children === null || children === undefined || children === false || children === "")
    return null;
  return (
    <p role="alert" id={id} className="text-body text-danger">
      {children}
    </p>
  );
}
