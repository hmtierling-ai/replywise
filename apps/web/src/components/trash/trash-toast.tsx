"use client";

import type { TrashFailureCode } from "@replywise/sync";
import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { untrashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { Button } from "@/components/ui/button";
import {
  describeTrashResult,
  describeUndoResult,
  TRASH_FAILURE_TEXT,
  type TrashResult,
} from "@/lib/trash-messages";

/** How long Undo stays available (spec M8 §2.4). */
export const UNDO_MS = 10_000;

/** Undo failures worth another try; not_allowed and send_in_progress will not change. */
const RETRYABLE: ReadonlySet<TrashFailureCode> = new Set([
  "gmail_error",
  "rate_limited",
  "needs_reauth",
]);

interface Toast {
  id: number;
  message: string;
  /** Ids Undo moves back; empty hides the button. */
  undoIds: string[];
}

interface TrashToastApi {
  showTrashResult(result: TrashResult): void;
  showMessage(message: string): void;
}

const TrashToastContext = createContext<TrashToastApi | null>(null);

export function useTrashToast(): TrashToastApi {
  const api = useContext(TrashToastContext);
  if (!api) throw new Error("useTrashToast must be used inside TrashToastProvider");
  return api;
}

/** Lives in the app layout, so a toast survives the navigation back to the list. */
export function TrashToastProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [toast, setToast] = useState<Toast | null>(null);
  const [undoing, setUndoing] = useState(false);
  const counter = useRef(0);

  const show = useCallback((message: string, undoIds: string[]) => {
    counter.current += 1;
    setToast({ id: counter.current, message, undoIds });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const { id } = toast;
    const timer = setTimeout(
      () => setToast((current) => (current?.id === id ? null : current)),
      UNDO_MS,
    );
    return () => clearTimeout(timer);
  }, [toast]);

  const api = useMemo<TrashToastApi>(
    () => ({
      showTrashResult: (result) => show(describeTrashResult(result), result.trashed),
      showMessage: (message) => show(message, []),
    }),
    [show],
  );

  async function undo(ids: string[]) {
    setUndoing(true);
    try {
      const result = await untrashThreadsAction({ threadIds: ids });
      // Threads Gmail may still restore on a second try keep their Undo button.
      const retry = result.failed.filter((f) => RETRYABLE.has(f.code)).map((f) => f.id);
      show(describeUndoResult(result), retry);
      router.refresh();
    } catch {
      show(TRASH_FAILURE_TEXT.gmail_error, ids);
    } finally {
      setUndoing(false);
    }
  }

  return (
    <TrashToastContext value={api}>
      {children}
      {/* Always mounted, so screen readers reliably announce text that appears in it. */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {toast?.message ?? ""}
      </div>
      {toast ? (
        // role=status keeps the toast findable; aria-live=off avoids a second announcement.
        <div
          role="status"
          aria-live="off"
          className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4"
        >
          <div className="flex items-center gap-3 rounded-md bg-primary px-4 py-2 text-primary-foreground shadow-overlay">
            <span className="text-body">{toast.message}</span>
            {toast.undoIds.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                // The toast sits on the inverted surface, so the ghost button needs inverted colors.
                className="text-primary-foreground hover:bg-primary-foreground/10"
                disabled={undoing}
                onClick={() => void undo(toast.undoIds)}
              >
                Undo
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </TrashToastContext>
  );
}
