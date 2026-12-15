import { Mail } from "lucide-react";
import { EmptyState } from "@/components/patterns/empty-state";
import { ThreadView } from "@/components/thread/thread-view";
import { requireUser } from "@/lib/auth";
import { loadThreadViewProps } from "@/lib/thread-view-data";

/** Right column with nothing opened (spec M9 §1). */
export function EmptyPane() {
  return <EmptyState icon={Mail} title="Select an email to read" headingAs="h2" />;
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
      <EmptyState
        title="This email could not be found"
        headingAs="h2"
        description="It may have been deleted or belong to another account."
      />
    );
  }
  return <ThreadView {...props} variant="pane" nextThreadId={nextId} />;
}
