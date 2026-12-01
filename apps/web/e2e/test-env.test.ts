import { describe, expect, it } from "vitest";
import { e2eDatabaseUrl, e2eRedisUrl } from "./test-env";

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
});
