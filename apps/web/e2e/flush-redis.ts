import { once } from "node:events";
import { createProducerConnection } from "@replywise/queue";
import { E2E_REDIS_DB, flushableE2eRedisUrl } from "./test-env";

// No worker runs during e2e, so the jobs the app enqueues would pile up in Redis db 1 across runs.
// playwright.config.ts chains this after `@replywise/db e2e:prepare`, with E2E_REDIS_URL from
// e2eRedisUrl(). Flushes database index 1 only: refuses any other index (never the dev db 0).
// Never prints the URL: it may hold a password.
let url: string;
try {
  url = flushableE2eRedisUrl();
} catch (error) {
  console.error(error instanceof Error ? error.message : "e2e Redis flush refused");
  process.exit(1);
}

const redis = createProducerConnection(url);
try {
  await once(redis, "ready");
  if (redis.options.db !== E2E_REDIS_DB) {
    throw new Error(`Refusing to flush: connection is not on Redis database ${E2E_REDIS_DB}`);
  }
  // Explicit, so the flush below can only ever hit index 1.
  await redis.select(E2E_REDIS_DB);
  await redis.flushdb();
  console.log(`e2e Redis database ${E2E_REDIS_DB} flushed`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "e2e Redis flush failed");
  process.exitCode = 1;
} finally {
  redis.disconnect();
}
