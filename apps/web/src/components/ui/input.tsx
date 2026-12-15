import * as React from "react"
import { cn } from "@/lib/utils"

/** Shared box look for text inputs and native selects. */
export const INPUT_BOX =
  "h-9 w-full min-w-0 rounded-md border border-border bg-surface px-3 text-body text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-focus-ring focus-visible:ring-2 focus-visible:ring-focus-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger file:border-0 file:bg-transparent file:text-label";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        INPUT_BOX,
        className
      )}
      {...props}
    />
  )
}

export { Input }
