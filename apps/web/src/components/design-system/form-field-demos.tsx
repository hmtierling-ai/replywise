"use client";

import { useId } from "react";
import { FormField } from "@/components/patterns/form-field";
import { Input } from "@/components/ui/input";

/** FormField samples; ids come from useId so each theme column gets distinct ones. */
export function FormFieldDemos() {
  const base = useId();
  return (
    <>
      <FormField id={`${base}-help`} label="With help" help="Helper text under the field.">
        {(describedBy) => <Input id={`${base}-help`} aria-describedby={describedBy} />}
      </FormField>
      <FormField id={`${base}-error`} label="With error" error="Something is wrong.">
        {(describedBy) => (
          <Input id={`${base}-error`} aria-invalid aria-describedby={describedBy} />
        )}
      </FormField>
    </>
  );
}
