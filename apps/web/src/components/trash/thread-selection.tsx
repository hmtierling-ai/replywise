"use client";

import { TRASH_MAX_THREADS } from "@replywise/core";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { trashThreadsAction } from "@/app/(app)/thread/trash-actions";
import { useReportSelection } from "@/components/inbox/reading-pane-context";
import { Button } from "@/components/ui/button";
import { useKeyShortcut } from "@/lib/keyboard";
import { rememberListPath } from "@/lib/last-list";
import { openHref } from "@/lib/reading-pane";
import { RECONNECT_TO_DELETE, TRASH_FAILURE_TEXT } from "@/lib/trash-messages";
import { useTrashToast } from "./trash-toast";

interface Selection {
  selected: ReadonlySet<string>;
  trashable: ReadonlySet<string>;
  /** Gmail rows whose mailbox must be reconnected: disabled checkbox tied to the hint. */
  reconnect: ReadonlySet<string>;
  /** TRASH_MAX_THREADS rows are selected: unticked rows are disabled and tied to the cap note. */
  full: boolean;
  toggle(id: string, on: boolean): void;
}

const SelectionContext = createContext<Selection | null>(null);

const HINT_ID = "list-trash-reconnect-hint";
const CAP_ID = "list-trash-cap-note";
const CAP_TEXT = `Up to ${TRASH_MAX_THREADS} at a time`;

/**
 * Row selection and "Delete selected" for one page of threads (spec M8 §2.4). `trashableIds` are
 * the rows of Gmail mailboxes with gmail.modify; `reconnectIds` the Gmail rows whose mailbox lacks
 * it (disabled checkbox plus the reconnect hint). Rows in neither list (not Gmail) get no checkbox.
 */
export function ThreadSelection({
  trashableIds,
  reconnectIds,
  children,
}: {
  trashableIds: string[];
  reconnectIds: string[];
  children: ReactNode;
}) {
  const router = useRouter();
  const { showTrashResult, showMessage } = useTrashToast();
  const trashable = useMemo(() => new Set(trashableIds), [trashableIds]);
  const reconnect = useMemo(() => new Set(reconnectIds), [reconnectIds]);
  const showReconnectHint = reconnect.size > 0;
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const pathname = usePathname();
  const query = useSearchParams().toString();
  // Opening a thread in the pane (`open`) is not a new list: keep the selection.
  const listPath = openHref(pathname, query, null);

  // Also on in-place navigation (e.g. another Other tab): remember it, start a fresh selection.
  useEffect(() => {
    rememberListPath(listPath);
    setSelected(new Set());
  }, [listPath]);

  // After a refresh, forget rows that left the page.
  useEffect(() => {
    setSelected((current) => new Set([...current].filter((id) => trashable.has(id))));
  }, [trashable]);

  const toggle = useCallback(
    (id: string, on: boolean) => {
      setSelected((current) => {
        const next = new Set(current);
        if (!on) next.delete(id);
        // One call trashes at most TRASH_MAX_THREADS: refuse ticking more.
        else if (trashable.has(id) && next.size < TRASH_MAX_THREADS) next.add(id);
        return next;
      });
    },
    [trashable],
  );

  useReportSelection(selected.size);

  const deleteSelected = useCallback(async () => {
    const ids = [...selected].slice(0, TRASH_MAX_THREADS);
    if (ids.length === 0 || busy) return;
    setBusy(true);
    try {
      const result = await trashThreadsAction({ threadIds: ids });
      setSelected(new Set());
      showTrashResult(result);
      router.refresh();
    } catch {
      showMessage(TRASH_FAILURE_TEXT.gmail_error);
    } finally {
      setBusy(false);
    }
  }, [selected, busy, showTrashResult, showMessage, router]);

  useKeyShortcut("#", () => void deleteSelected(), selected.size > 0);

  const full = selected.size >= TRASH_MAX_THREADS;
  const value = useMemo(
    () => ({ selected, trashable, reconnect, full, toggle }),
    [selected, trashable, reconnect, full, toggle],
  );
  const allSelected = trashable.size > 0 && [...trashable].every((id) => selected.has(id));

  return (
    <SelectionContext value={value}>
      {trashable.size > 0 || showReconnectHint ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-label sm:px-6">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={allSelected}
              disabled={trashable.size === 0}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? new Set([...trashable].slice(0, TRASH_MAX_THREADS))
                    : new Set(),
                )
              }
            />
            Select all on this page
          </label>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={selected.size === 0 || busy}
            aria-describedby={showReconnectHint ? HINT_ID : undefined}
            onClick={() => void deleteSelected()}
          >
            Delete selected
          </Button>
          {full ? (
            <span id={CAP_ID} className="text-meta text-muted-foreground">
              {CAP_TEXT}
            </span>
          ) : null}
          {showReconnectHint ? (
            <Link
              id={HINT_ID}
              href="/settings/mailboxes"
              className="text-label text-muted-foreground underline underline-offset-4"
            >
              {RECONNECT_TO_DELETE}
            </Link>
          ) : null}
        </div>
      ) : null}
      {children}
    </SelectionContext>
  );
}

export function RowCheckbox({ threadId, label }: { threadId: string; label: string }) {
  const selection = useContext(SelectionContext);
  if (!selection) return null;
  const canSelect = selection.trashable.has(threadId);
  const needsReconnect = !canSelect && selection.reconnect.has(threadId);
  // Not Gmail: Trash does not apply, so no dead checkbox.
  if (!canSelect && !needsReconnect) return null;
  const checked = selection.selected.has(threadId);
  const capped = canSelect && selection.full && !checked;
  return (
    <div className="flex shrink-0 items-center pl-4 sm:pl-6">
      <input
        type="checkbox"
        className="size-4"
        aria-label={`Select ${label}`}
        disabled={!canSelect || capped}
        aria-describedby={needsReconnect ? HINT_ID : capped ? CAP_ID : undefined}
        checked={checked}
        onChange={(event) => selection.toggle(threadId, event.target.checked)}
      />
    </div>
  );
}
