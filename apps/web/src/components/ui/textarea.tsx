import * as React from "react"
import { cn } from "@/lib/utils"

/** Box and text metrics shared with the placeholder mirror (it must match to the pixel). */
const TEXTAREA_BOX =
  "rounded-md border px-3 py-2 text-body whitespace-pre-wrap break-words [scrollbar-gutter:stable]"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        TEXTAREA_BOX,
        "block w-full border-border bg-surface text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-focus-ring focus-visible:ring-2 focus-visible:ring-focus-ring/30 disabled:opacity-50 aria-invalid:border-danger",
        className
      )}
      {...props}
    />
  )
}

export { Textarea, TEXTAREA_BOX }
