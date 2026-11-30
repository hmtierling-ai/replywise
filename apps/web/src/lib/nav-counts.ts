import "server-only";
import { countThreadViews, type ThreadViewCounts } from "@replywise/db";
import { unstable_rethrow } from "next/navigation";
import { getSession } from "./auth";
import { getDb } from "./db";
import { errorFields } from "./log-fields";
import { getLogger } from "./logger";

/** Nav badge counts for the signed-in user; null when signed out or on any error. */
export async function loadNavCounts(): Promise<ThreadViewCounts | null> {
  try {
    const session = await getSession();
    if (!session) return null;
    return await countThreadViews(getDb(), session.user.id);
  } catch (error) {
    // Next.js prerender/dynamic-usage control flow must propagate, not be logged as a failure.
    unstable_rethrow(error);
    // Fixed message plus the error class only: DB error messages can echo query parameters.
    getLogger().error({ error: errorFields(error) }, "nav counts failed");
    return null;
  }
}
