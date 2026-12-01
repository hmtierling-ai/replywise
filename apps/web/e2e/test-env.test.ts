import { describe, expect, it } from "vitest";
import { e2eDatabaseUrl, e2eRedisUrl, flushableE2eRedisUrl } from "./test-env";

// A Vitest unit test, not a Playwright spec: playwright.config.ts only collects *.spec.ts.
describe("e2e test env", () => {
  it("swaps only the database name in DATABASE_URL", () => {
    const env = {
      DATABASE_URL: "postgres://user:s%40cret@db.internal:6543/replywise?sslmode=disable",
    };
    expect(e2eDatabaseUrl(env)).toBe(
      "postgres://user:s%40cret@db.internal:6543/replywise_test?sslmode=disable",
    );
  });

  it("swaps only the database index in REDIS_URL", () => {
    expect(e2eRedisUrl({ REDIS_URL: "redis://localhost:6379" })).toBe("redis://localhost:6379/1");
    expect(e2eRedisUrl({ REDIS_URL: "redis://:pw@cache:6380/0" })).toBe("redis://:pw@cache:6380/1");
  });

  it("fails without the dev variables instead of guessing", () => {
    expect(() => e2eDatabaseUrl({})).toThrow("DATABASE_URL must be set for e2e");
    expect(() => e2eRedisUrl({})).toThrow("REDIS_URL must be set for e2e");
  });

  it("never echoes the value of a malformed URL", () => {
    expect(() => e2eDatabaseUrl({ DATABASE_URL: "not a url secret-pw" })).toThrow(
      /^DATABASE_URL is not a valid URL$/,
    );
  });

  it("allows flushing only Redis database index 1", () => {
    expect(flushableE2eRedisUrl({ E2E_REDIS_URL: "redis://localhost:6379/1" })).toBe(
      "redis://localhost:6379/1",
    );
    const derived = e2eRedisUrl({ REDIS_URL: "redis://:pw@cache:6380/0" });
    expect(flushableE2eRedisUrl({ E2E_REDIS_URL: derived })).toBe(derived);
    for (const url of [
      "redis://localhost:6379",
      "redis://localhost:6379/",
      "redis://localhost:6379/0",
      "redis://localhost:6379/01",
      "redis://localhost:6379/1/",
      "redis://localhost:6379/11",
      "redis://localhost:6379/1x",
      "redis://localhost:6379/1?db=0",
    ]) {
      expect(() => flushableE2eRedisUrl({ E2E_REDIS_URL: url }), url).toThrow(
        /^Refusing to flush: E2E_REDIS_URL is not Redis database 1$/,
      );
    }
  });

  it("refuses to flush without a valid E2E_REDIS_URL, never echoing it", () => {
    expect(() => flushableE2eRedisUrl({})).toThrow("E2E_REDIS_URL must be set for e2e");
    expect(() => flushableE2eRedisUrl({ E2E_REDIS_URL: "not a url secret-pw" })).toThrow(
      /^E2E_REDIS_URL is not a valid URL$/,
    );
  });
});
