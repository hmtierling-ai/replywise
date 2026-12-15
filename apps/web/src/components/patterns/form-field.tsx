import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { FieldError } from "./field-error";

/** Label + control + help + error, with aria-describedby wired (spec M10 §2.2). */
export function FormField({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const ids = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(ids.length > 0 ? ids.join(" ") : undefined)}
      {help ? (
        <p id={`${id}-help`} className="text-meta text-muted-foreground">
          {help}
        </p>
      ) : null}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}
