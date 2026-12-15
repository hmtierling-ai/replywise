import { CATEGORY_META, canTrashMailbox, type InboxCategory } from "@replywise/core";
import {
  type InboxThread,
  listInboxThreads,
  listMailAccounts,
  listOtherThreads,
  listSentThreads,
  type MailAccountSummary,
  type OtherTab,
  type SearchThread,
  type ThreadLocation,
} from "@replywise/db";
import Link from "next/link";
import { connection } from "next/server";
import { CategoryBadge } from "@/components/inbox/category-badge";
import { OTHER_TAB_TEXT } from "@/components/inbox/other-tabs";
import { ReadingPane } from "@/components/inbox/reading-pane";
import { ThreadRowLink } from "@/components/inbox/thread-row-link";
import { LocalTime } from "@/components/local-time";
import { EmptyState } from "@/components/patterns/empty-state";
import { ListRow } from "@/components/patterns/list-row";
import { RowCheckbox, ThreadSelection } from "@/components/trash/thread-selection";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emptyInboxState, formatParticipants, formatThreadTime } from "@/lib/inbox-format";
import { cn } from "@/lib/utils";

export type ThreadListView =
  | { kind: "inbox"; category?: InboxCategory }
  | { kind: "sent" }
  | { kind: "other"; tab: OtherTab | null };

const LOCATION_TEXT: Record<ThreadLocation, string> = {
  inbox: "Inbox",
  other: "Other",
  sent: "Sent",
  archived: "Archived",
};

function loadThreads(
  db: ReturnType<typeof getDb>,
  userId: string,
  view: ThreadListView,
): Promise<InboxThread[]> {
  if (view.kind === "sent") return listSentThreads(db, userId);
  if (view.kind === "other") return listOtherThreads(db, userId, { tab: view.tab });
  return listInboxThreads(db, userId, view.category ? { category: view.category } : {});
}

/** Empty copy for views that are not the main inbox (which has its own sync-aware states). */
function emptyView(view: ThreadListView): { title: string; description: string } | null {
  if (view.kind === "sent") {
    return {
      title: "No sent mail yet",
      description: "Conversations you wrote in during the last 30 days show up here.",
    };
  }
  if (view.kind === "other") {
    return view.tab
      ? {
          title: `Nothing in ${OTHER_TAB_TEXT[view.tab]}`,
          description: "Gmail files this kind of mail under its own tab.",
        }
      : {
          title: "Nothing in Other",
          description: "Promotions, social and update mail you never replied to shows up here.",
        };
  }
  if (view.category) {
    return {
      title: `Nothing in ${CATEGORY_META[view.category].label}`,
      description: CATEGORY_META[view.category].description,
    };
  }
  return null;
}

/** Reads the session and DB; render inside <Suspense>. */
export async function ThreadList({
  view,
  openId = null,
}: {
  view: ThreadListView;
  openId?: string | null;
}) {
  const user = await requireUser();
  await connection();
  const db = getDb();
  const mailboxes = await listMailAccounts(db, user.id);
  if (mailboxes.length === 0) {
    return (
      <EmptyState
        headingAs="h1"
        framed
        title="No mailboxes connected"
        description="Connect Gmail and Replywise will bring in your last 30 days of mail and sort it by what needs you."
        action={
          <Button asChild size="sm">
            <Link href="/settings/mailboxes">Connect a mailbox</Link>
          </Button>
        }
      />
    );
  }

  const threads = await loadThreads(db, user.id, view);
  if (threads.length === 0) {
    const emptyState = renderEmptyState(view, mailboxes);
    return openId ? <ReadingPane list={emptyState} openId={openId} rowIds={[]} /> : emptyState;
  }
  const now = new Date();
  return (
    <ReadingPane
      list={<ThreadRows threads={threads} mailboxes={mailboxes} now={now} />}
      openId={openId}
      rowIds={threads.map((thread) => thread.id)}
    />
  );
}

/** The list's empty copy (unchanged from M8): view-specific, else the inbox sync states. */
function renderEmptyState(view: ThreadListView, mailboxes: MailAccountSummary[]) {
  const empty = emptyView(view);
  if (empty)
    return <EmptyState headingAs="h1" framed title={empty.title} description={empty.description} />;
  const state = emptyInboxState(mailboxes);
  if (state === "syncing") {
    return (
      <EmptyState
        headingAs="h1"
        title="Syncing your inbox…"
        description="Replywise is bringing in the last 30 days of mail. This usually takes a few minutes."
      />
    );
  }
  if (state === "needs_attention") {
    return (
      <EmptyState
        headingAs="h1"
        title="Your mailbox needs attention"
        description="Replywise can't sync right now. Check Settings → Mailboxes."
        action={
          <Button asChild size="sm">
            <Link href="/settings/mailboxes">Open mailboxes</Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      headingAs="h1"
      framed
      title="You're all caught up"
      description="There is nothing in your inbox right now."
    />
  );
}

export type RowMailbox = Pick<
  MailAccountSummary,
  "id" | "provider" | "emailAddress" | "grantedScopes"
>;

export function ThreadRows({
  threads,
  mailboxes,
  now,
}: {
  threads: Array<InboxThread | SearchThread>;
  mailboxes: RowMailbox[];
  now: Date;
}) {
  const ownEmails = mailboxes.map((m) => m.emailAddress);
  const trashableBoxes = new Set(mailboxes.filter((m) => canTrashMailbox(m)).map((m) => m.id));
  // Gmail mailboxes connected before M8: Trash needs one reconnect (spec M8 §2.1).
  const reconnectBoxes = new Set(
    mailboxes.filter((m) => m.provider === "gmail" && !canTrashMailbox(m)).map((m) => m.id),
  );
  const trashableIds = threads.filter((t) => trashableBoxes.has(t.mailAccountId)).map((t) => t.id);
  const reconnectIds = threads.filter((t) => reconnectBoxes.has(t.mailAccountId)).map((t) => t.id);
  return (
    <ThreadSelection trashableIds={trashableIds} reconnectIds={reconnectIds}>
      <ul className="divide-y divide-border">
        {threads.map((thread) => (
          <li key={thread.id} className="flex items-stretch">
            <RowCheckbox threadId={thread.id} label={thread.subject || "(no subject)"} />
            <ThreadRowLink
              threadId={thread.id}
              unread={thread.isUnread}
              className={cn(
                "flex min-w-0 flex-1 flex-col gap-0.5 py-3 pr-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset sm:pr-6",
                // Rows without a checkbox (not Gmail) keep the list's usual left padding.
                trashableBoxes.has(thread.mailAccountId) || reconnectBoxes.has(thread.mailAccountId)
                  ? "pl-3"
                  : "pl-4 sm:pl-6",
              )}
            >
              {(open) => (
                <ListRow
                  open={open}
                  unread={thread.isUnread}
                  sender={formatParticipants(thread.participants, ownEmails)}
                  subject={thread.subject || "(no subject)"}
                  count={thread.messageCount}
                  time={
                    <LocalTime
                      iso={thread.lastMessageAt.toISOString()}
                      serverText={formatThreadTime(thread.lastMessageAt, now)}
                    />
                  }
                  snippet={thread.snippet}
                  reason={thread.reasons?.[0]}
                  chips={
                    <>
                      {thread.category ? <CategoryBadge category={thread.category} /> : null}
                      {"location" in thread ? (
                        <Chip variant="outline">{LOCATION_TEXT[thread.location]}</Chip>
                      ) : null}
                    </>
                  }
                />
              )}
            </ThreadRowLink>
          </li>
        ))}
      </ul>
    </ThreadSelection>
  );
}

const SKELETON_ROWS = ["a", "b", "c", "d", "e", "f"];

export function ThreadListSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:px-6" aria-hidden>
      {SKELETON_ROWS.map((row) => (
        <div key={row} className="h-14 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  );
}
