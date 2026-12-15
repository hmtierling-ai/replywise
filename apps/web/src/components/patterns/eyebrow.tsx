import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Mono uppercase section label ("SUMMARY", "WHY"). */
export function Eyebrow({
  as: Tag = "p",
  className,
  children,
}: {
  as?: "p" | "span" | "h2" | "h3";
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cn("text-label text-muted-foreground", className)}>{children}</Tag>;
}
