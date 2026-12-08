import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureDatabase, MIGRATIONS_FOLDER, runMigrations } from "./migrate";
import { TEST_DATABASE_URL } from "./testing";

const SCRATCH = "replywise_m8_0007";
const target = new URL(TEST_DATABASE_URL);
target.pathname = `/${SCRATCH}`;
const admin = new URL(TEST_DATABASE_URL);
admin.pathname = "/postgres";

/** A copy of the migrations folder whose journal stops at `lastIdx`. */
function migrationsUpTo(lastIdx: number): string {
  const dir = mkdtempSync(join(tmpdir(), "replywise-migrations-"));
  cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number }>;
  };
  journal.entries = journal.entries.filter((e) => e.idx <= lastIdx);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

async function dropScratch() {
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
  try {
    await sql.unsafe(`drop database if exists "${SCRATCH}" with (force)`);
  } finally {
    await sql.end();
  }
}

beforeAll(dropScratch);
afterAll(dropScratch);

describe("migration 0007 (AI by default, Off option)", () => {
  it("moves rule users to AI, keeps chosen models and changes the defaults", async () => {
    await ensureDatabase(target.toString());
    const before = migrationsUpTo(6);
    try {
      await runMigrations(target.toString(), before);
    } finally {
      rmSync(before, { recursive: true, force: true });
    }

    const sql = postgres(target.toString(), { max: 1, onnotice: () => undefined });
    try {
      await sql`insert into users (id, name, email) values
        ('u-rules', 'R', 'r@example.com'), ('u-opus', 'O', 'o@example.com'),
        ('u-new', 'N', 'n@example.com')`;
      // 0005 put everyone on rules by default; u-opus also chose a model.
      await sql`insert into user_preferences (user_id) values ('u-rules')`;
      await sql`insert into user_preferences (user_id, classification_model)
        values ('u-opus', 'claude-opus-5-5')`;

      await runMigrations(target.toString());

      const rows = await sql<
        { user_id: string; prioritization: string; classification_model: string }[]
      >`select user_id, prioritization, classification_model from user_preferences order by user_id`;
      expect(rows.map((r) => [r.user_id, r.prioritization, r.classification_model])).toEqual([
        ["u-opus", "ai", "claude-opus-5-5"],
        ["u-rules", "ai", "claude-opus-5-5"],
      ]);

      await sql`insert into user_preferences (user_id) values ('u-new')`;
      const [fresh] = await sql<{ prioritization: string; classification_model: string }[]>`
        select prioritization, classification_model from user_preferences where user_id = 'u-new'`;
      expect(fresh).toEqual({ prioritization: "ai", classification_model: "claude-haiku-5-5" });

      await sql`update user_preferences set prioritization = 'off' where user_id = 'u-new'`;
      await sql`update user_preferences set prioritization = 'rules' where user_id = 'u-opus'`;
      await expect(
        sql`update user_preferences set prioritization = 'bogus' where user_id = 'u-new'`,
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await sql.end();
    }
  });
});
