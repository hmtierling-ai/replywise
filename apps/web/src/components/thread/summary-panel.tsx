import type { ThreadSummary } from "@replywise/db";
import Link from "next/link";
import { Eyebrow } from "@/components/patterns/eyebrow";
import { FieldError } from "@/components/patterns/field-error";
import { SummarizeForm } from "@/components/thread/summarize-form";
import { Chip } from "@/components/ui/chip";
import { Panel, PanelBody } from "@/components/ui/panel";
import { generationError } from "@/lib/draft-messages";

export function SummaryPanel({
  threadId,
  summary,
  stuck,
  newestMessageId,
  hasValidKey,
}: {
  threadId: string;
  summary: ThreadSummary | null;
  /** Pending for longer than PENDING_STALE_MS: shown as failed so it can be retried. */
  stuck: boolean;
  newestMessageId: string | null;
  hasValidKey: boolean;
}) {
  const keyLink = (
    <Link href="/settings/ai" className="text-body underline underline-offset-4">
      Add your Anthropic key to summarize
    </Link>
  );
  const action = (label: string) =>
    hasValidKey ? <SummarizeForm threadId={threadId} label={label} /> : keyLink;

  let content: React.ReactNode;
  if (!summary) {
    content = action("Summarize");
  } else if (summary.status === "pending" && stuck) {
    content = (
      <div className="flex flex-col items-start gap-2">
        <FieldError>Summarizing took too long.</FieldError>
        {action("Try again")}
      </div>
    );
  } else if (summary.status === "pending") {
    content = (
      <>
        <p role="status" className="text-heading">
          Summarizing…
        </p>
        {summary.summary ? (
          <p className="mt-2 whitespace-pre-wrap text-body text-muted-foreground">
            {summary.summary}
          </p>
        ) : null}
      </>
    );
  } else if (summary.status === "failed") {
    content = (
      <div className="flex flex-col items-start gap-2">
        <FieldError>{generationError(summary.error ?? "internal")}</FieldError>
        {action("Try again")}
      </div>
    );
  } else {
    const stale = summary.throughMessageId !== newestMessageId;
    content = (
      <div className="flex flex-col items-start gap-2">
        {stale ? <Chip variant="outline">Out of date</Chip> : null}
        <p className="whitespace-pre-wrap text-body">{summary.summary}</p>
        {action("Refresh summary")}
      </div>
    );
  }

  return (
    <section aria-label="Thread summary" className="mt-4">
      <Panel>
        <PanelBody className="flex flex-col gap-2">
          <Eyebrow as="h2">Summary</Eyebrow>
          {content}
        </PanelBody>
      </Panel>
    </section>
  );
}
