import type { TrashFailure, TrashFailureCode } from "@replywise/sync";

export interface TrashResult {
  trashed: string[];
  failed: TrashFailure[];
}

export interface UntrashResult {
  restored: string[];
  failed: TrashFailure[];
}

/** Shown where a mailbox lacks gmail.modify (spec M8 §2.1). */
export const RECONNECT_TO_DELETE = "Reconnect Gmail to allow deleting";

export const TRASH_FAILURE_TEXT: Record<TrashFailureCode, string> = {
  not_allowed: "Not allowed for this mailbox",
  send_in_progress: "Cancel the scheduled send first",
  needs_reauth: "Reconnect Gmail in Settings → Mailboxes",
  rate_limited: "Too many deletions — try again in a minute",
  gmail_error: "Gmail did not respond — try again",
};

function failureSummary(failed: readonly TrashFailure[]): string {
  const counts = new Map<TrashFailureCode, number>();
  for (const failure of failed) counts.set(failure.code, (counts.get(failure.code) ?? 0) + 1);
  return [...counts].map(([code, n]) => `${TRASH_FAILURE_TEXT[code]} (${n})`).join("; ");
}

export function describeTrashResult(result: TrashResult): string {
  const n = result.trashed.length;
  const head =
    n === 0
      ? "Nothing moved to Trash"
      : n === 1
        ? "Moved to Trash"
        : `${n} conversations moved to Trash`;
  return result.failed.length > 0 ? `${head}. Not moved: ${failureSummary(result.failed)}` : head;
}

export function describeUndoResult(result: UntrashResult): string {
  const n = result.restored.length;
  const head =
    n === 0 ? "Nothing restored" : n === 1 ? "Restored from Trash" : `${n} conversations restored`;
  return result.failed.length > 0
    ? `${head}. Not restored: ${failureSummary(result.failed)}`
    : head;
}
