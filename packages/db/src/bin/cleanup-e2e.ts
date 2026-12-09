import { assertLocalDatabase, cleanupE2eUsers, parseCleanupArgs } from "../cleanup-e2e";
import { createDb } from "../client";

// Dev-only maintenance (spec M7a §6). Dry run by default; --apply deletes. Never prints the URL.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
let apply: boolean;
try {
  assertLocalDatabase(url);
  ({ apply } = parseCleanupArgs(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : "cleanup:e2e: invalid arguments");
  process.exit(1);
}
const { db, close } = createDb(url, { max: 1 });
try {
  const counts = await cleanupE2eUsers(db, { apply });
  console.log(apply ? "Deleted e2e data:" : "Dry run, nothing deleted. Would delete:");
  for (const [key, value] of Object.entries(counts)) console.log(`  ${key}: ${value}`);
  if (!apply) console.log("Run `pnpm --filter @replywise/db cleanup:e2e --apply` to delete.");
} finally {
  await close();
}
