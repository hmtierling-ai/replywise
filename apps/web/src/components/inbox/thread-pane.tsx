import { Inbox } from "lucide-react";
import { ThreadView } from "@/components/thread/thread-view";
import { requireUser } from "@/lib/auth";
import { loadThreadViewProps } from "@/lib/thread-view-data";

function PaneMessage({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-muted">
        <Inbox className="size-5 text-muted-foreground" aria-hidden />
      </div>
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

/** Right column with nothing opened (spec M9 §1). */
export function EmptyPane() {
  return <PaneMessage title="Select an email to read" />;
}

export function PaneSkeleton() {
  return <div className="h-64 w-full animate-pulse px-6 py-6" aria-hidden />;
}

/**
 * The opened thread beside the list (spec M9 §1): same loader and checks as /thread/<id>.
 * Unknown or foreign ids stay inside the pane instead of a 404 page.
 */
export async function ThreadPane({
  threadId,
  nextId,
}: {
  threadId: string;
  nextId: string | null;
}) {
  const user = await requireUser();
  const props = await loadThreadViewProps(user.id, threadId);
  if (!props) {
    return (
      <PaneMessage
        title="This email could not be found"
        description="It may have been deleted or belong to another account."
      />
    );
  }
  return <ThreadView {...props} variant="pane" nextThreadId={nextId} />;
}
