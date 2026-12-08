import { getAiCredentialSummary, getPrioritization } from "@replywise/db";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

/** Reads the session and DB; render inside <Suspense>. Only users who chose AI need a key. */
export async function AiStatusBanner() {
  const user = await requireUser();
  const db = getDb();
  const [prioritization, credential] = await Promise.all([
    getPrioritization(db, user.id),
    getAiCredentialSummary(db, user.id),
  ]);
  if (prioritization !== "ai" || credential?.status === "valid") return null;
  const rejected = credential?.status === "invalid";
  return (
    <p
      role="status"
      className="mx-4 mt-4 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm sm:mx-6"
    >
      {rejected
        ? "Anthropic rejected your API key, so classification is paused. "
        : "Add your Anthropic API key to sort mail into Urgent, Important, Needs Reply, Informational and Low Priority. "}
      <Link href="/settings/ai" className="font-medium underline underline-offset-4">
        {rejected ? "Update key" : "Add key"}
      </Link>
    </p>
  );
}
