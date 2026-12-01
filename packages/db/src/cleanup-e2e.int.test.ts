import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanupE2eUsers } from "./cleanup-e2e";
import type { Db } from "./client";
import { auditLogs, users } from "./schema/index";
import { insertMailAccount, insertThread, insertUser, resetTestDb, setupTestDb } from "./testing";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

describe("cleanupE2eUsers", () => {
  it("only counts in a dry run, then deletes @example.com users and nothing else", async () => {
    const e2e = await insertUser(db, { email: "e2e-1764500000000-abc123@example.com" });
    await insertUser(db, { email: "E2E-2@EXAMPLE.COM" }); // matched case-insensitively
    const real = await insertUser(db, { email: "me@gmail.com" });
    const lookalike = await insertUser(db, { email: "me@example.com.br" });
    const box = await insertMailAccount(db, e2e.id);
    await insertThread(db, box.id);
    await insertThread(db, box.id);
    const realBox = await insertMailAccount(db, real.id);
    await insertThread(db, realBox.id);
    await db.insert(auditLogs).values([
      { userId: e2e.id, action: "mailbox.connected" },
      { userId: real.id, action: "mailbox.connected" },
    ]);

    const expected = {
      users: 2,
      mailboxes: 1,
      threads: 2,
      drafts: 0,
      usageEvents: 0,
      auditLogs: 1,
    };
    expect(await cleanupE2eUsers(db, { apply: false })).toEqual(expected);
    expect(await db.select().from(users)).toHaveLength(4);

    expect(await cleanupE2eUsers(db, { apply: true })).toEqual(expected);
    const left = (await db.select({ id: users.id }).from(users)).map((u) => u.id).sort();
    expect(left).toEqual([real.id, lookalike.id].sort());
    expect(await db.select().from(auditLogs)).toHaveLength(1);
  });
});
