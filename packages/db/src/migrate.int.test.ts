import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { ensureDatabase } from "./migrate";
import { TEST_DATABASE_URL } from "./testing";

const SCRATCH = "replywise_m7a_ensure";

describe("ensureDatabase", () => {
  it("creates a missing database once and leaves existing ones alone", async () => {
    const target = new URL(TEST_DATABASE_URL);
    target.pathname = `/${SCRATCH}`;
    const admin = new URL(TEST_DATABASE_URL);
    admin.pathname = "/postgres";
    const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
    try {
      await sql.unsafe(`drop database if exists "${SCRATCH}"`);
      expect(await ensureDatabase(target.toString())).toBe(true);
      expect(await ensureDatabase(target.toString())).toBe(false);
      expect(await ensureDatabase(TEST_DATABASE_URL)).toBe(false);
    } finally {
      await sql.unsafe(`drop database if exists "${SCRATCH}"`);
      await sql.end();
    }
  });

  it("refuses database names it would have to quote", async () => {
    await expect(ensureDatabase("postgres://u:p@localhost:5432/bad-name")).rejects.toThrow(
      "unsupported database name",
    );
  });
});
