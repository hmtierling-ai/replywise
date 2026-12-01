import { AI_LIMIT_WINDOW_MS, type AiTask } from "@replywise/core";
import { type SQL, sql } from "drizzle-orm";
import type { DbExecutor } from "../client";
import { aiUsageEvents, replyDrafts, threadSummaries } from "../schema/ai";
import { mailAccounts, threads } from "../schema/mail";
import { PENDING_STALE_MS } from "./generation";

/**
 * SQL scalar: recorded usage events of one user (a SQL expression) and task in the rolling hour
 * before `now`. The one counting rule shared by countAiRequests and the classification scan.
 */
export function recentAiUsageSql(userId: SQL, task: AiTask, now: Date): SQL {
  const since = new Date(now.getTime() - AI_LIMIT_WINDOW_MS).toISOString();
  return sql`(
    select count(*) from ${aiUsageEvents} e
    where e.user_id = ${userId} and e.task = ${task}::ai_task
      and e.created_at >= ${since}::timestamptz
  )`;
}

/**
 * AI calls of one user and task in the rolling hour (spec M7a §2): recorded usage events plus
 * requests still in flight — fresh pending summaries for `summarize`, fresh pending reply drafts
 * for `draft` (stale ones, older than PENDING_STALE_MS, no longer block anything). `classify` has
 * no pending rows. The web actions and the worker compare it with AI_HOURLY_LIMITS[task].
 */
export async function countAiRequests(
  db: DbExecutor,
  userId: string,
  task: AiTask,
  now: Date,
): Promise<number> {
  const pendingSince = new Date(now.getTime() - PENDING_STALE_MS).toISOString();
  let inFlight: SQL = sql`0`;
  if (task === "summarize") {
    inFlight = sql`(
      select count(*) from ${threadSummaries} s
      join ${threads} t on t.id = s.thread_id
      join ${mailAccounts} ma on ma.id = t.mail_account_id
      where ma.user_id = ${userId} and s.status = 'pending'
        and s.requested_at >= ${pendingSince}::timestamptz
    )`;
  } else if (task === "draft") {
    inFlight = sql`(
      select count(*) from ${replyDrafts} d
      where d.user_id = ${userId} and d.status = 'pending'
        and d.created_at >= ${pendingSince}::timestamptz
    )`;
  }
  const rows = await db.execute<{ n: number }>(sql`
    select (${recentAiUsageSql(sql`${userId}`, task, now)} + ${inFlight})::int as n
  `);
  return Number([...rows][0]?.n ?? 0);
}
