import type { ReplyTone } from "@replywise/core";
import type { ThreadInsight, ThreadSummary } from "@replywise/db";
import type { ThreadView as ThreadViewData } from "@replywise/sync";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { PaneBackLink } from "@/components/inbox/pane-back-link";
import { LocalTime } from "@/components/local-time";
import { InsightPanel } from "@/components/thread/insight-panel";
import { PendingRefresher } from "@/components/thread/pending-refresher";
import { type DraftView, ReplyComposer } from "@/components/thread/reply-composer";
import { SummaryPanel } from "@/components/thread/summary-panel";
import { DeleteThreadButton } from "@/components/trash/delete-thread-button";
import { Panel } from "@/components/ui/panel";
import { buildEmailDocument, gmailThreadUrl, sanitizeEmailHtml } from "@/lib/email-html";
import { formatThreadTime } from "@/lib/inbox-format";
import { EmailFrame } from "./email-frame";

const name = (a: { name: string | null; address: string }) => a.name ?? a.address;

export function ThreadView({
  view,
  insight,
  summary,
  summaryStuck,
  drafts,
  defaultTone,
  hasValidKey,
  pending,
  now,
  variant = "page",
  nextThreadId = null,
}: {
  view: ThreadViewData;
  insight: ThreadInsight | null;
  summary: ThreadSummary | null;
  summaryStuck: boolean;
  drafts: DraftView[];
  defaultTone: ReplyTone;
  hasValidKey: boolean;
  pending: boolean;
  now: Date;
  variant?: "page" | "pane";
  nextThreadId?: string | null;
}) {
  const inPane = variant === "pane";
  const Heading = inPane ? "h2" : "h1";
  return (
    <article
      className={inPane ? "w-full px-4 py-6 sm:px-6" : "mx-auto w-full max-w-3xl px-4 py-6 sm:px-6"}
    >
      {inPane ? (
        <PaneBackLink />
      ) : (
        <Link href="/inbox" className="text-label text-muted-foreground hover:text-foreground">
          ← All mail
        </Link>
      )}
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <Heading className="text-title">{view.subject || "(no subject)"}</Heading>
        {view.mailbox.provider === "gmail" ? (
          <div className="flex flex-wrap items-start gap-3">
            <a
              href={gmailThreadUrl(view.mailbox.emailAddress, view.providerThreadId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-label text-muted-foreground hover:text-foreground"
            >
              Open in Gmail <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <DeleteThreadButton
              threadId={view.id}
              canTrash={view.mailbox.canTrash}
              {...(inPane ? { pane: { nextId: nextThreadId } } : {})}
            />
          </div>
        ) : null}
      </header>
      {insight ? <InsightPanel insight={insight} /> : null}
      <SummaryPanel
        threadId={view.id}
        summary={summary}
        stuck={summaryStuck}
        newestMessageId={view.messages.at(-1)?.id ?? null}
        hasValidKey={hasValidKey}
      />
      <PendingRefresher active={pending} />
      {view.bodiesUnavailable ? (
        <p
          role="status"
          className="mt-4 rounded-md border border-border bg-surface px-3 py-2 text-body"
        >
          Some message bodies could not be loaded right now. Showing previews instead.
        </p>
      ) : null}
      <ol className="mt-6 flex flex-col gap-4">
        {view.messages.map((message) => (
          <li key={message.id}>
            <Panel>
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                <p className="text-body">
                  <span className="text-heading">
                    {message.isFromUser ? "You" : name(message.from)}
                  </span>{" "}
                  <span className="text-meta text-muted-foreground">
                    to {message.to.map(name).join(", ") || "(no recipients)"}
                  </span>
                </p>
                <LocalTime
                  iso={message.sentAt.toISOString()}
                  serverText={formatThreadTime(message.sentAt, now)}
                  className="text-meta text-muted-foreground"
                />
              </div>
              <div className="p-3">
                {message.body?.html ? (
                  <EmailFrame srcDoc={buildEmailDocument(sanitizeEmailHtml(message.body.html))} />
                ) : (
                  <p className="whitespace-pre-wrap px-1 text-body">
                    {message.body?.text || message.snippet || "(no content)"}
                  </p>
                )}
              </div>
            </Panel>
          </li>
        ))}
      </ol>
      <ReplyComposer
        threadId={view.id}
        drafts={drafts}
        defaultTone={defaultTone}
        hasValidKey={hasValidKey}
        mailboxEmail={view.mailbox.emailAddress}
        gmailThreadHref={
          view.mailbox.provider === "gmail"
            ? gmailThreadUrl(view.mailbox.emailAddress, view.providerThreadId)
            : null
        }
        now={now}
      />
    </article>
  );
}
