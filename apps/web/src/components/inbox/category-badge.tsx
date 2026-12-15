import { CATEGORY_META, type InboxCategory } from "@replywise/core";
import { Chip } from "@/components/ui/chip";

/** Plan ruling 4: only Urgent draws the accent; the label carries the rest. */
const VARIANT = {
  urgent: "accent",
  important: "neutral",
  needs_reply: "neutral",
  informational: "outline",
  low_priority: "outline",
} as const satisfies Record<InboxCategory, "accent" | "neutral" | "outline">;

export function CategoryBadge({ category }: { category: InboxCategory }) {
  return (
    <Chip variant={VARIANT[category]} data-category={category}>
      {CATEGORY_META[category].label}
    </Chip>
  );
}
