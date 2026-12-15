import type { ThreadInsight } from "@replywise/db";
import { CategoryBadge } from "@/components/inbox/category-badge";
import { Panel, PanelBody } from "@/components/ui/panel";
import { formatScores } from "@/lib/inbox-format";

export function InsightPanel({ insight }: { insight: ThreadInsight }) {
  return (
    <section aria-label="Why Replywise sorted this thread" className="mt-4">
      <Panel>
        <PanelBody>
          <div className="flex flex-wrap items-center gap-2 text-body">
            <CategoryBadge category={insight.category} />
            <span className="text-meta text-muted-foreground">
              {formatScores(insight.urgency, insight.importance)}
            </span>
            {insight.needsReply ? (
              <span className="text-meta text-muted-foreground">· Needs your reply</span>
            ) : null}
            <span className="ml-auto text-label text-muted-foreground">
              {insight.source === "rules" ? "Sorted by rules" : "Sorted by AI"}
            </span>
          </div>
          <ul className="mt-2 list-disc pl-5 text-body">
            {insight.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </PanelBody>
      </Panel>
    </section>
  );
}
