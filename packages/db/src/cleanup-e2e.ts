import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { aiUsageEvents, replyDrafts } from "./schema/ai";
import { auditLogs } from "./schema/audit";
import { users } from "./schema/auth";
import { mailAccounts, threads } from "./schema/mail";

/** Every e2e user is `<prefix>-<time>-<rand>@example.com` (apps/web/e2e/helpers.ts). */
export const E2E_EMAIL_PATTERN = "%@example.com";

export interface E2eCleanupCounts {
  users: number;
  mailboxes: number;
  threads: number;
  drafts: number;
  usageEvents: number;
  auditLogs: number;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** cleanup:e2e deletes users; it may only ever run against a local Postgres (spec M7b §1.6). */
export function assertLocalDatabase(url: string): void {
  const parsed = new URL(url);
  // postgres.js lets a `host` query parameter override the URL host, so refuse it outright.
  if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.searchParams.has("host")) {
    throw new Error("cleanup:e2e: refusing a non-local database host");
  }
}

/**
 * Parses the cleanup:e2e CLI arguments. Only `--apply` is accepted (plus the `--` separator pnpm
 * may forward); anything else throws, so a typo never silently turns into a dry run or a delete.
 */
export function parseCleanupArgs(argv: readonly string[]): { apply: boolean } {
  let apply = false;
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    throw new Error("cleanup:e2e: unknown argument (only --apply is supported)");
  }
  return { apply };
}

/**
 * Counts (dry run) or deletes the users whose email ends with @example.com (spec M7a §6). FK
 * cascades remove their sessions, mailboxes, threads, insights, drafts and usage; their audit
 * rows (FK set null) are deleted explicitly. A real address never matches the suffix.
 */
export async function cleanupE2eUsers(
  db: Db,
  options: { apply: boolean },
): Promise<E2eCleanupCounts> {
  const e2eUsers = sql`(select id from ${users} where lower(email) like ${E2E_EMAIL_PATTERN})`;
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{
      users: number;
      mailboxes: number;
      threads: number;
      drafts: number;
      usage_events: number;
      audit_logs: number;
    }>(sql`
      select
        (select count(*) from ${users} where id in ${e2eUsers})::int as users,
        (select count(*) from ${mailAccounts} where user_id in ${e2eUsers})::int as mailboxes,
        (select count(*) from ${threads} t
          join ${mailAccounts} ma on ma.id = t.mail_account_id
          where ma.user_id in ${e2eUsers})::int as threads,
        (select count(*) from ${replyDrafts} where user_id in ${e2eUsers})::int as drafts,
        (select count(*) from ${aiUsageEvents} where user_id in ${e2eUsers})::int as usage_events,
        (select count(*) from ${auditLogs} where user_id in ${e2eUsers})::int as audit_logs
    `);
    const row = [...rows][0];
    const counts: E2eCleanupCounts = {
      users: Number(row?.users ?? 0),
      mailboxes: Number(row?.mailboxes ?? 0),
      threads: Number(row?.threads ?? 0),
      drafts: Number(row?.drafts ?? 0),
      usageEvents: Number(row?.usage_events ?? 0),
      auditLogs: Number(row?.audit_logs ?? 0),
    };
    if (options.apply) {
      await tx.execute(sql`delete from ${auditLogs} where user_id in ${e2eUsers}`);
      await tx.execute(sql`delete from ${users} where id in ${e2eUsers}`);
    }
    return counts;
  });
}
