import * as React from "react"
import { cn } from "@/lib/utils"

function Panel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel"
      className={cn("flex flex-col rounded-lg border border-border bg-surface text-foreground", className)}
      {...props}
    />
  )
}

function PanelHeader({
  eyebrow,
  title,
  description,
  titleAs: Title = "div",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  description?: React.ReactNode
  titleAs?: "h1" | "h2" | "h3" | "div"
}) {
  return (
    <div data-slot="panel-header" className={cn("flex flex-col gap-1 px-5 pt-5", className)} {...props}>
      {eyebrow ? <p className="text-label text-muted-foreground">{eyebrow}</p> : null}
      {title ? <Title className="text-title">{title}</Title> : null}
      {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      {children}
    </div>
  )
}

function PanelBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="panel-body" className={cn("px-5 py-4", className)} {...props} />
}

function PanelFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-footer"
      className={cn("flex items-center gap-3 border-t border-border px-5 py-4", className)}
      {...props}
    />
  )
}

export { Panel, PanelHeader, PanelBody, PanelFooter }
