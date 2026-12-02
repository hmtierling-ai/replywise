"use server";

import { TRASH_MAX_THREADS } from "@replywise/core";
import { insertAuditLog } from "@replywise/db";
import { moveThreads, type TrashDirection, type TrashFailure } from "@replywise/sync";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
import { requestContext } from "@/lib/mailbox";
import { getLimiterStore } from "@/lib/redis-limiter";
import { getTrashDeps } from "@/lib/sync";
import { countTrashOperations } from "@/lib/trash-limit";
import type { TrashResult, UntrashResult } from "@/lib/trash-messages";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 1-50 string ids, deduplicated; anything else is ignored (null). Checked before any I/O. */
function parseIds(input: unknown): string[] | null {
  const raw = (input as { threadIds?: unknown } | null)?.threadIds;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > TRASH_MAX_THREADS) return null;
  return [...new Set(raw.filter((id): id is string => typeof id === "string"))];
}

async function run(
  input: unknown,
  direction: TrashDirection,
): Promise<{ done: string[]; failed: TrashFailure[] }> {
  const user = await requireUser();
  const ids = parseIds(input);
  if (!ids) return { done: [], failed: [] };
  const valid = ids.filter((id) => UUID.test(id));
  const failed: TrashFailure[] = ids
    .filter((id) => !UUID.test(id))
    .map((id) => ({ id, code: "not_allowed" }));
  if (valid.length === 0) return { done: [], failed };

  // Only trashing spends the budget: Undo must always work right after a large trash.
  let allowed = true;
  if (direction === "trash") {
    try {
      allowed = await countTrashOperations(getLimiterStore(), user.id, valid.length, Date.now());
    } catch (error) {
      // Fail closed (spec M8 §2.3).
      getLogger().warn({ error: errorFields(error) }, "trash limiter unavailable");
      allowed = false;
    }
  }
  if (!allowed) {
    const refused = valid.map((id): TrashFailure => ({ id, code: "rate_limited" }));
    return { done: [], failed: [...failed, ...refused] };
  }

  let outcome: Awaited<ReturnType<typeof moveThreads>>;
  try {
    outcome = await moveThreads(getTrashDeps(), { userId: user.id, threadIds: valid, direction });
  } catch (error) {
    // Only a failure before any Gmail call (e.g. loading the targets) gets here, and the local
    // relabel failure is caught inside: nothing is known to be done, so no audit row.
    getLogger().warn({ direction, error: errorFields(error) }, "trash failed");
    const lost = valid.map((id): TrashFailure => ({ id, code: "gmail_error" }));
    return { done: [], failed: [...failed, ...lost] };
  }
  if (outcome.done.length > 0) {
    // Ids only (spec M8 §2.3); best effort, never fails the user's action.
    try {
      const context = requestContext(await headers());
      await insertAuditLog(getDb(), {
        userId: user.id,
        action: direction === "trash" ? "threads.trashed" : "threads.untrashed",
        targetType: "thread",
        metadata: { count: outcome.done.length, mailAccountIds: outcome.mailAccountIds },
        ip: context.ip,
        userAgent: context.userAgent,
      });
    } catch (error) {
      getLogger().warn({ direction, error: errorFields(error) }, "trash audit failed");
    }
  }
  if (outcome.done.length > 0) revalidatePath("/", "layout");
  return { done: outcome.done, failed: [...failed, ...outcome.failed] };
}

/** Moves 1-50 of the user's Gmail threads to Trash (spec M8 §2.3). */
export async function trashThreadsAction(input: { threadIds: string[] }): Promise<TrashResult> {
  const { done, failed } = await run(input, "trash");
  return { trashed: done, failed };
}

/** Undo: moves the threads back out of Trash. */
export async function untrashThreadsAction(input: { threadIds: string[] }): Promise<UntrashResult> {
  const { done, failed } = await run(input, "untrash");
  return { restored: done, failed };
}
