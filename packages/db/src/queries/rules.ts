import {
  deriveCategory,
  type EmailAddress,
  type InboxCategory,
  type Prioritization,
  prioritizeByRules,
  RULES_MODEL,
  RULES_VERSION,
} from "@replywise/core";
import { sql } from "drizzle-orm";
import type { Db, DbExecutor } from "../client";
import { threadInsights, userPreferences } from "../schema/ai";
import { mailAccounts, messages, threads } from "../schema/mail";
import { setPrioritization } from "./ai";
import { notTrashedSql, otherThreadSql } from "./threads";

/** Threads re-scored when a user switches to Rules, newest first (spec M8 §3.2). */
export const RULES_RECOMPUTE_LIMIT = 1000;
/** Rows per INSERT … ON CONFLICT statement. */
const WRITE_CHUNK = 200;

export interface RuleCandidate {
  threadId: string;
  mailAccountId: string;
  mailboxEmail: string;
  labels: string[];
  /** The newest message, which is inbound. */
  messageId: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  subject: string;
  /** The newest message carries bulk-mail headers. */
  isBulk: boolean;
}

/**
 * The user's INBOX threads that are not Other (spec M6 §4) and whose newest message is not the
 * user's: the threads rules may score (spec M8 §3.2). Threads the user answered last keep the
 * answered-thread recompute (`markThreadAnswered`). Newest first.
 */
export async function listRuleCandidates(
  db: DbExecutor,
  userId: string,
  options: { threadIds: readonly string[] | null; limit: number },
): Promise<RuleCandidate[]> {
  if (options.threadIds?.length === 0 || options.limit <= 0) return [];
  const only = options.threadIds
    ? sql`and t.id in (${sql.join(
        options.threadIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql``;
  const rows = await db.execute<{
    thread_id: string;
    mail_account_id: string;
    mailbox_email: string;
    labels: string[];
    message_id: string;
    from_address: EmailAddress;
    to_addresses: EmailAddress[];
    cc_addresses: EmailAddress[];
    subject: string;
    is_bulk: boolean;
  }>(sql`
    select t.id as thread_id, t.mail_account_id, ma.email_address as mailbox_email,
      t.provider_labels as labels, latest.id as message_id, latest.from_address,
      latest.to_addresses, latest.cc_addresses, latest.subject, latest.is_bulk
    from ${threads} t
    join ${mailAccounts} ma on ma.id = t.mail_account_id
    cross join lateral (
      select m.id, m.from_address, m.to_addresses, m.cc_addresses, m.subject, m.is_from_user, m.is_bulk
      from ${messages} m
      where m.thread_id = t.id
      order by m.sent_at desc, m.id desc
      limit 1
    ) latest
    where ma.user_id = ${userId}
      and t.provider_labels @> array['INBOX']::text[]
      and ${notTrashedSql(sql`t.provider_labels`)}
      and not ${otherThreadSql(sql`t.id`, sql`t.provider_labels`)}
      and latest.is_from_user = false
      ${only}
    order by t.last_message_at desc
    limit ${options.limit}
  `);
  return [...rows].map((r) => ({
    threadId: r.thread_id,
    mailAccountId: r.mail_account_id,
    mailboxEmail: r.mailbox_email,
    labels: r.labels,
    messageId: r.message_id,
    from: r.from_address,
    to: r.to_addresses,
    cc: r.cc_addresses,
    subject: r.subject,
    isBulk: r.is_bulk,
  }));
}

/**
 * Of `addresses`, the lower-cased ones the user has sent mail to (To or Cc) from this mailbox.
 * Reads only the user's own messages (`messages_account_from_user_idx`).
 */
export async function listKnownCorrespondents(
  db: DbExecutor,
  mailAccountId: string,
  addresses: readonly string[],
): Promise<Set<string>> {
  const wanted = [...new Set(addresses.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length === 0) return new Set();
  const rows = await db.execute<{ address: string }>(sql`
    select distinct lower(r.value ->> 'address') as address
    from ${messages} m
    cross join lateral jsonb_array_elements(m.to_addresses || m.cc_addresses) r
    where m.mail_account_id = ${mailAccountId}
      and m.is_from_user = true
      and lower(r.value ->> 'address') in (${sql.join(
        wanted.map((a) => sql`${a}`),
        sql`, `,
      )})
  `);
  return new Set([...rows].map((r) => r.address));
}

export interface RuleInsightWrite {
  threadId: string;
  category: InboxCategory;
  urgency: number;
  importance: number;
  needsReply: boolean;
  reasons: string[];
  classifiedThroughMessageId: string;
}

/**
 * Writes rule rows (source 'rules', no AI provider). Rule rows and stale AI rows (classified
 * through an older message) are always replaced. An AI row for the same newest message is
 * replaced only with `overwriteAi: true` AND when the thread owner's preferences row says Rules
 * (no row means AI, the default): that second check lives in SQL so no caller can make an AI
 * user's scan pay twice for one message.
 */
export async function upsertRuleInsights(
  db: DbExecutor,
  rows: readonly RuleInsightWrite[],
  options: { overwriteAi: boolean },
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(threadInsights)
    .values(
      rows.map((row) => ({
        ...row,
        source: "rules" as const,
        aiProvider: null,
        model: RULES_MODEL,
        promptVersion: RULES_VERSION,
      })),
    )
    .onConflictDoUpdate({
      target: threadInsights.threadId,
      set: {
        category: sql`excluded.category`,
        urgency: sql`excluded.urgency`,
        importance: sql`excluded.importance`,
        needsReply: sql`excluded.needs_reply`,
        reasons: sql`excluded.reasons`,
        classifiedThroughMessageId: sql`excluded.classified_through_message_id`,
        source: sql`excluded.source`,
        aiProvider: sql`excluded.ai_provider`,
        model: sql`excluded.model`,
        promptVersion: sql`excluded.prompt_version`,
        updatedAt: new Date(),
      },
      setWhere: sql`${threadInsights.source} = 'rules'
        or ${threadInsights.classifiedThroughMessageId} <> excluded.classified_through_message_id
        or (${options.overwriteAi}::boolean and exists (
          select 1 from ${threads} ot
          join ${mailAccounts} oma on oma.id = ot.mail_account_id
          join ${userPreferences} oup on oup.user_id = oma.user_id and oup.prioritization = 'rules'
          where ot.id = ${threadInsights.threadId}
        ))`,
    });
}

/**
 * Scores the user's candidate threads with `prioritizeByRules` and writes them (spec M8 §3.2).
 * `threadIds: null` scores the newest RULES_RECOMPUTE_LIMIT candidates. Returns the number of
 * candidates scored.
 */
export async function applyRuleInsights(
  db: DbExecutor,
  input: { userId: string; threadIds: readonly string[] | null; overwriteAi: boolean },
): Promise<number> {
  const limit = input.threadIds ? input.threadIds.length : RULES_RECOMPUTE_LIMIT;
  const candidates = await listRuleCandidates(db, input.userId, {
    threadIds: input.threadIds,
    limit,
  });
  if (candidates.length === 0) return 0;

  const byMailbox = new Map<string, RuleCandidate[]>();
  for (const candidate of candidates) {
    byMailbox.set(candidate.mailAccountId, [
      ...(byMailbox.get(candidate.mailAccountId) ?? []),
      candidate,
    ]);
  }
  const known = new Map<string, Set<string>>();
  for (const [mailAccountId, list] of byMailbox) {
    known.set(
      mailAccountId,
      await listKnownCorrespondents(
        db,
        mailAccountId,
        list.map((c) => c.from.address),
      ),
    );
  }

  const rows: RuleInsightWrite[] = candidates.map((c) => {
    const scores = prioritizeByRules({
      mailboxEmail: c.mailboxEmail,
      labels: c.labels,
      from: c.from,
      to: c.to,
      cc: c.cc,
      subject: c.subject,
      newestInboundIsBulk: c.isBulk,
      // Normalized exactly as listKnownCorrespondents normalizes the addresses it looks up.
      knownCorrespondent:
        known.get(c.mailAccountId)?.has(c.from.address.trim().toLowerCase()) ?? false,
    });
    return {
      threadId: c.threadId,
      category: deriveCategory(scores),
      urgency: scores.urgency,
      importance: scores.importance,
      needsReply: scores.needsReply,
      reasons: scores.reasons,
      classifiedThroughMessageId: c.messageId,
    };
  });
  for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
    await upsertRuleInsights(db, rows.slice(i, i + WRITE_CHUNK), {
      overwriteAi: input.overwriteAi,
    });
  }
  return rows.length;
}

/** AI rows re-scored per `convergeRuleInsights` call (one minutely maintenance run). */
export const RULES_CONVERGE_LIMIT = 200;

/**
 * Converges users on Rules (a preferences row saying 'rules'; no row means AI, and Off users keep
 * their insights as they are) who still hold
 * AI-sourced insights, e.g. from before M8: re-scores up to `limit` of those threads, newest
 * first, through `applyRuleInsights`. Only rule candidates are picked, so AI rows rules cannot
 * score (the user answered last, archived, Other) never fill the batch. Worker-only.
 */
export async function convergeRuleInsights(
  db: DbExecutor,
  options: { limit?: number } = {},
): Promise<{ users: number; threads: number }> {
  const limit = options.limit ?? RULES_CONVERGE_LIMIT;
  if (limit <= 0) return { users: 0, threads: 0 };
  const rows = await db.execute<{ thread_id: string; user_id: string }>(sql`
    select t.id as thread_id, ma.user_id
    from ${threadInsights} ti
    join ${threads} t on t.id = ti.thread_id
    join ${mailAccounts} ma on ma.id = t.mail_account_id
    join ${userPreferences} up on up.user_id = ma.user_id and up.prioritization = 'rules'
    cross join lateral (
      select m.is_from_user
      from ${messages} m
      where m.thread_id = t.id
      order by m.sent_at desc, m.id desc
      limit 1
    ) latest
    where ti.source = 'ai'
      and t.provider_labels @> array['INBOX']::text[]
      and ${notTrashedSql(sql`t.provider_labels`)}
      and not ${otherThreadSql(sql`t.id`, sql`t.provider_labels`)}
      and latest.is_from_user = false
    order by t.last_message_at desc
    limit ${limit}
  `);
  const byUser = new Map<string, string[]>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.thread_id]);
  let scored = 0;
  for (const [userId, threadIds] of byUser) {
    scored += await applyRuleInsights(db, { userId, threadIds, overwriteAi: true });
  }
  return { users: byUser.size, threads: scored };
}

/**
 * Saves the user's choice. Switching to Rules re-scores the newest RULES_RECOMPUTE_LIMIT INBOX
 * threads in the same transaction, so the lists change on the next render. Switching to AI writes
 * no insight: the next scan reclassifies rule rows from the last 7 days. Switching to Off only
 * saves the preference; existing insights stay as they are.
 */
export async function switchPrioritization(
  db: Db,
  userId: string,
  value: Prioritization,
): Promise<number> {
  return db.transaction(async (tx) => {
    await setPrioritization(tx, userId, value);
    if (value !== "rules") return 0;
    return applyRuleInsights(tx, { userId, threadIds: null, overwriteAi: true });
  });
}
