import type { ReactNode } from "react";
import { Suspense } from "react";
import { ReadingPaneProvider } from "@/components/inbox/reading-pane-context";
import { EmptyPane, PaneSkeleton, ThreadPane } from "@/components/inbox/thread-pane";
import { pickNeighbor } from "@/lib/reading-pane";
import { cn } from "@/lib/utils";

/** List pages: narrow below lg, full height with two scrolling columns from lg (spec M9 §1). */
export const LIST_PAGE_CLASS =
  "mx-auto w-full max-w-4xl lg:flex lg:h-dvh lg:max-w-none lg:flex-col";

/**
 * List on the left, opened thread on the right. Below lg only one column shows: the list, or the
 * pane when a thread is open (CSS only, so server and client render the same markup).
 */
export function ReadingPane({
  list,
  openId,
  rowIds,
}: {
  list: ReactNode;
  openId: string | null;
  rowIds: readonly string[];
}) {
  return (
    <ReadingPaneProvider>
      <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(20rem,2fr)_3fr] lg:grid-rows-[minmax(0,1fr)]">
        <section
          aria-label="Threads"
          className={cn(
            "relative min-w-0 lg:overflow-y-auto lg:border-r lg:border-border",
            openId && "hidden lg:block",
          )}
        >
          {list}
        </section>
        <section
          aria-label="Reading pane"
          className={cn("relative min-w-0 lg:overflow-y-auto", !openId && "hidden lg:block")}
        >
          {openId ? (
            <Suspense key={openId} fallback={<PaneSkeleton />}>
              <ThreadPane threadId={openId} nextId={pickNeighbor(rowIds, openId)} />
            </Suspense>
          ) : (
            <EmptyPane />
          )}
        </section>
      </div>
    </ReadingPaneProvider>
  );
}
