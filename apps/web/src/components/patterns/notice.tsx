import { CircleAlert, Info, type LucideIcon, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONE = {
  info: { icon: Info, className: "border-border bg-surface text-foreground" },
  warning: { icon: TriangleAlert, className: "border-accent/40 bg-surface text-foreground" },
  danger: { icon: CircleAlert, className: "border-danger/40 bg-surface text-danger" },
} as const;

/** An inline message box: banners, limits, flashes (spec M10 §2.2). */
export function Notice({
  tone = "info",
  icon,
  className,
  children,
}: {
  tone?: keyof typeof TONE;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  const Icon = icon ?? TONE[tone].icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-body",
        TONE[tone].className,
        className,
      )}
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", tone === "warning" && "text-accent")}
        aria-hidden
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
