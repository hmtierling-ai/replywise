import { TRASH_MAX_THREADS } from "@replywise/core";
import { listTrashTargets, setThreadsTrashed, type TrashTarget } from "@replywise/db";
import { type GmailModifyFactory, ProviderHttpError } from "@replywise/mail";
import {
  getValidAccessToken,
  type MailboxDeps,
  MailboxNotReadyError,
  ReauthRequiredError,
} from "@replywise/mailbox";
import { mapWithConcurrency } from "./concurrency";

/** Gmail calls in flight per request (spec M8 §2.3). */
export const TRASH_CONCURRENCY = 5;

export type TrashFailureCode =
  | "not_allowed"
  | "send_in_progress"
  | "needs_reauth"
  | "rate_limited"
  | "gmail_error";

export interface TrashFailure {
  id: string;
  code: TrashFailureCode;
}

export interface TrashOutcome {
  /** Thread ids Gmail moved, in request order. */
  done: string[];
  failed: TrashFailure[];
  /** Mailboxes of the moved threads (for the audit row). */
  mailAccountIds: string[];
}

export type TrashDirection = "trash" | "untrash";

/** Structural logger (pino-compatible); receives ids and the error class only. */
export interface TrashLogger {
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface TrashDeps extends MailboxDeps {
  gmailModify: GmailModifyFactory;
  logger?: TrashLogger;
}

export function trashFailureCode(error: unknown): TrashFailureCode {
  if (error instanceof ReauthRequiredError || error instanceof MailboxNotReadyError) {
    return "needs_reauth";
  }
  if (error instanceof ProviderHttpError) {
    if (error.rateLimited) return "rate_limited";
    // 401: the token is no longer valid; 403 (not a quota error): the grant lacks access.
    if (error.status === 401 || error.status === 403) return "needs_reauth";
  }
  return "gmail_error";
}

type Access = { token: string } | { code: TrashFailureCode };

/**
 * Moves the user's threads to Trash or back (spec M8 §2.3). `threadIds` must be UUIDs; at most
 * TRASH_MAX_THREADS are handled. Threads of other users, of non-Gmail mailboxes or of mailboxes
 * without gmail.modify are `not_allowed`; a thread whose reply is scheduled or sending cannot be
 * trashed. Gmail is called with concurrency TRASH_CONCURRENCY; once all calls have settled, the
 * threads Gmail moved are relabeled locally in one batch. Gmail's untrash may only remove TRASH,
 * so a restored thread with inbound mail also gets INBOX back in Gmail (the same rule as the local
 * relabel); if that fails, the thread counts as not restored. A failed local relabel is logged and
 * the threads still count as done: Gmail moved them and the next sync reconciles the labels.
 * Never throws for a per-thread failure.
 */
export async function moveThreads(
  deps: TrashDeps,
  input: { userId: string; threadIds: readonly string[]; direction: TrashDirection },
): Promise<TrashOutcome> {
  const ids = [...new Set(input.threadIds)].slice(0, TRASH_MAX_THREADS);
  const targets = new Map(
    (await listTrashTargets(deps.db, input.userId, ids)).map((t) => [t.id, t]),
  );
  const failed: TrashFailure[] = [];
  const eligible: TrashTarget[] = [];
  for (const id of ids) {
    const target = targets.get(id);
    if (target?.provider !== "gmail" || !target.canModify) {
      failed.push({ id, code: "not_allowed" });
    } else if (input.direction === "trash" && target.sendInProgress) {
      failed.push({ id, code: "send_in_progress" });
    } else {
      eligible.push(target);
    }
  }

  // One token per mailbox, outside any transaction: a refresh may call Google.
  const access = new Map<string, Access>();
  for (const mailAccountId of new Set(eligible.map((t) => t.mailAccountId))) {
    try {
      access.set(mailAccountId, {
        token: (await getValidAccessToken(deps, mailAccountId)).accessToken,
      });
    } catch (error) {
      access.set(mailAccountId, { code: trashFailureCode(error) });
    }
  }

  const results = await mapWithConcurrency(
    eligible,
    TRASH_CONCURRENCY,
    async (target): Promise<TrashFailure | null> => {
      const granted = access.get(target.mailAccountId) ?? { code: "gmail_error" as const };
      if ("code" in granted) return { id: target.id, code: granted.code };
      const api = deps.gmailModify(granted.token);
      try {
        if (input.direction === "trash") {
          await api.trashThread(target.providerThreadId);
        } else {
          await api.untrashThread(target.providerThreadId);
          if (target.hasInbound) {
            await api.modifyThreadLabels(target.providerThreadId, { addLabelIds: ["INBOX"] });
          }
        }
        return null;
      } catch (error) {
        return { id: target.id, code: trashFailureCode(error) };
      }
    },
  );

  const moved = eligible.filter((_, index) => results[index] === null);
  for (const result of results) if (result) failed.push(result);
  const done = moved.map((t) => t.id);
  if (done.length > 0) {
    try {
      await setThreadsTrashed(deps.db, input.userId, done, input.direction === "trash");
    } catch (error) {
      // Gmail already moved them: report done so Undo stays available; sync fixes the labels.
      deps.logger?.warn(
        {
          direction: input.direction,
          threadIds: done,
          error: { name: error instanceof Error ? error.name : typeof error },
        },
        "trash relabel failed",
      );
    }
  }
  return { done, failed, mailAccountIds: [...new Set(moved.map((t) => t.mailAccountId))] };
}
