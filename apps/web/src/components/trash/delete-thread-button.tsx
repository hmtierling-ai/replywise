"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { trashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { Button } from "@/components/ui/button";
import { useKeyShortcut } from "@/lib/keyboard";
import { lastListPath } from "@/lib/last-list";
import { RECONNECT_TO_DELETE, TRASH_FAILURE_TEXT } from "@/lib/trash-messages";
import { useTrashToast } from "./trash-toast";

/** Thread view Delete (Gmail mailboxes, spec M8 §2.4); `#` does the same. */
export function DeleteThreadButton({
  threadId,
  canTrash,
}: {
  threadId: string;
  canTrash: boolean;
}) {
  const router = useRouter();
  const { showTrashResult } = useTrashToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = useCallback(async () => {
    if (!canTrash || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await trashThreadsAction({ threadIds: [threadId] });
      if (result.trashed.length === 0) {
        const failure = result.failed[0];
        setError(TRASH_FAILURE_TEXT[failure ? failure.code : "gmail_error"]);
        return;
      }
      showTrashResult(result);
      router.push(lastListPath());
    } catch {
      setError(TRASH_FAILURE_TEXT.gmail_error);
    } finally {
      setBusy(false);
    }
  }, [canTrash, busy, threadId, showTrashResult, router]);

  useKeyShortcut("#", () => void remove(), canTrash);

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!canTrash || busy}
        aria-describedby={canTrash ? undefined : "trash-reconnect-hint"}
        onClick={() => void remove()}
      >
        Delete
      </Button>
      {canTrash ? null : (
        <Link
          id="trash-reconnect-hint"
          href="/settings/mailboxes"
          className="text-xs text-muted-foreground underline underline-offset-4"
        >
          {RECONNECT_TO_DELETE}
        </Link>
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
