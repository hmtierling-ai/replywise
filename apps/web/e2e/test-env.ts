/**
 * e2e runs against its own database and Redis index (spec M7a §6), derived from the dev env so
 * no extra configuration is needed. Never print these URLs: they hold credentials.
 */
export const E2E_DATABASE_NAME = "replywise_test";
export const E2E_REDIS_DB = 1;

type Env = Partial<Record<string, string | undefined>>;

function requiredUrl(env: Env, name: "DATABASE_URL" | "REDIS_URL" | "E2E_REDIS_URL"): URL {
  const value = env[name];
  if (!value) throw new Error(`${name} must be set for e2e`);
  try {
    return new URL(value);
  } catch {
    // Not the value: it holds a password.
    throw new Error(`${name} is not a valid URL`);
  }
}

/** DATABASE_URL with its database name replaced by replywise_test (same Postgres server). */
export function e2eDatabaseUrl(env: Env = process.env): string {
  const url = requiredUrl(env, "DATABASE_URL");
  url.pathname = `/${E2E_DATABASE_NAME}`;
  return url.toString();
}

/** REDIS_URL with database index 1, so e2e jobs never reach a dev worker on index 0. */
export function e2eRedisUrl(env: Env = process.env): string {
  const url = requiredUrl(env, "REDIS_URL");
  url.pathname = `/${E2E_REDIS_DB}`;
  return url.toString();
}

/**
 * E2E_REDIS_URL (set by playwright.config.ts from e2eRedisUrl()) when it names exactly database
 * index 1 and nothing else could change the index; throws otherwise. flush-redis.ts flushes only
 * this URL, so the dev worker's index 0 is never flushed.
 */
export function flushableE2eRedisUrl(env: Env = process.env): string {
  const url = requiredUrl(env, "E2E_REDIS_URL");
  if (url.pathname !== `/${E2E_REDIS_DB}` || url.search !== "" || url.hash !== "") {
    throw new Error(`Refusing to flush: E2E_REDIS_URL is not Redis database ${E2E_REDIS_DB}`);
  }
  return url.toString();
}
