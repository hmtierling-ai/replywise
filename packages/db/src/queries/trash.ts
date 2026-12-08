import { GMAIL_MODIFY_SCOPE, type MailProviderId } from "@replywise/core";
import { and, arrayContains, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "../client";
import { replyDrafts } from "../schema/ai";
import { mailAccounts, messages, threads } from "../schema/mail";

export interface TrashTarget {
  id: string;
  providerThreadId: string;
  mailAccountId: string;
  provider: MailProviderId;
  /** The mailbox's stored grant includes gmail.modify (spec M8 §2.1). */
  canModify: boolean;
  /** A reply draft of the thread is scheduled or sending (spec M8 §2.3). */
  sendInProgress: boolean;
  /** The thread has a message the user did not send: Undo puts it back in the inbox. */
  hasInbound: boolean;
}

/**
 * The one rule for "Undo restores INBOX": the thread has a message the user did not send (a
 * Sent-only thread never was in the inbox). Shared by the local relabel and the Gmail call.
 */
const hasInboundSql = () => sql<boolean>`exists (
  select 1 from ${messages} im
  where im.thread_id = ${threads.id} and im.is_from_user = false
)`;

/**
 * The user's threads among `threadIds` (UUIDs), joined to their mailbox in one query. Threads of
 * other users are simply absent, so callers report them as not allowed.
 */
export async function listTrashTargets(
  db: DbExecutor,
  userId: string,
  threadIds: readonly string[],
): Promise<TrashTarget[]> {
  if (threadIds.length === 0) return [];
  return db
    .select({
      id: threads.id,
      providerThreadId: threads.providerThreadId,
      mailAccountId: threads.mailAccountId,
      provider: mailAccounts.provider,
      canModify: sql<boolean>`${GMAIL_MODIFY_SCOPE} = any(${mailAccounts.grantedScopes})`,
      sendInProgress: sql<boolean>`exists (
        select 1 from ${replyDrafts} d
        where d.thread_id = ${threads.id} and d.status in ('scheduled', 'sending')
      )`,
      hasInbound: hasInboundSql(),
    })
    .from(threads)
    .innerJoin(mailAccounts, eq(threads.mailAccountId, mailAccounts.id))
    .where(and(eq(mailAccounts.userId, userId), inArray(threads.id, [...threadIds])));
}

/**
 * Mirrors a successful Gmail trash/untrash locally, in the same request (spec M8 §2.3), so the
 * thread leaves (or rejoins) the lists at once; the next sync reconciles. Trash adds TRASH and
 * removes INBOX. Untrash removes TRASH and restores INBOX only when the thread has a message the
 * user did not send (a Sent-only thread never was in the inbox). Labels stay sorted, as
 * `summarizeThread` writes them. Only the user's threads change, and untrash only
 * threads labelled TRASH.
 */
export async function setThreadsTrashed(
  db: DbExecutor,
  userId: string,
  threadIds: readonly string[],
  trashed: boolean,
): Promise<number> {
  if (threadIds.length === 0) return 0;
  const labels = trashed
    ? sql`array(
        select distinct l
        from unnest(array_append(array_remove(${threads.providerLabels}, 'INBOX'), 'TRASH')) as l
        order by l
      )`
    : sql`array(
        select distinct l
        from unnest(
          array_remove(${threads.providerLabels}, 'TRASH') ||
          case when ${hasInboundSql()} then array['INBOX']::text[] else array[]::text[] end
        ) as l
        order by l
      )`;
  const rows = await db
    .update(threads)
    .set({ providerLabels: labels, updatedAt: new Date() })
    .where(
      and(
        inArray(threads.id, [...threadIds]),
        // Untrash touches only threads in Trash: an archived thread never gains INBOX.
        trashed ? undefined : arrayContains(threads.providerLabels, ["TRASH"]),
        inArray(
          threads.mailAccountId,
          db
            .select({ id: mailAccounts.id })
            .from(mailAccounts)
            .where(eq(mailAccounts.userId, userId)),
        ),
      ),
    )
    .returning({ id: threads.id });
  return rows.length;
}
