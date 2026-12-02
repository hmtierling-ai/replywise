import { GMAIL_MODIFY_SCOPE } from "@replywise/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { replyDrafts } from "../schema/ai";
import { threads } from "../schema/mail";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "../testing";
import { searchThreads } from "./search";
import { listInboxThreads, listSentThreads } from "./threads";
import { listTrashTargets, setThreadsTrashed } from "./trash";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

async function seed() {
  const alice = await insertUser(db);
  const bob = await insertUser(db);
  const box = await insertMailAccount(db, alice.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
  const oldBox = await insertMailAccount(db, alice.id, { grantedScopes: [] });
  const bobBox = await insertMailAccount(db, bob.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
  const inbox = await insertThread(db, box.id, {
    subject: "Quarterly report",
    providerLabels: ["INBOX", "UNREAD"],
  });
  await insertMessage(db, inbox.id, box.id);
  const sentOnly = await insertThread(db, box.id, {
    subject: "Quarterly report draft",
    providerLabels: ["SENT"],
  });
  await insertMessage(db, sentOnly.id, box.id, { isFromUser: true });
  const legacy = await insertThread(db, oldBox.id, { providerLabels: ["INBOX"] });
  const bobs = await insertThread(db, bobBox.id, { providerLabels: ["INBOX"] });
  return { alice, bob, box, inbox, sentOnly, legacy, bobs };
}

const labelsOf = async (id: string) =>
  (await db.select({ labels: threads.providerLabels }).from(threads).where(eq(threads.id, id)))[0]
    ?.labels;

describe("listTrashTargets", () => {
  it("returns only the user's threads, with the scope and running-send flags", async () => {
    const s = await seed();
    const targets = await listTrashTargets(db, s.alice.id, [s.inbox.id, s.legacy.id, s.bobs.id]);
    expect(targets.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [
        {
          id: s.inbox.id,
          providerThreadId: s.inbox.providerThreadId,
          mailAccountId: s.box.id,
          provider: "gmail",
          canModify: true,
          sendInProgress: false,
        },
        {
          id: s.legacy.id,
          providerThreadId: s.legacy.providerThreadId,
          mailAccountId: s.legacy.mailAccountId,
          provider: "gmail",
          canModify: false,
          sendInProgress: false,
        },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await listTrashTargets(db, s.alice.id, [])).toEqual([]);

    for (const status of ["scheduled", "sending"] as const) {
      await db.delete(replyDrafts);
      await db.insert(replyDrafts).values({
        threadId: s.inbox.id,
        userId: s.alice.id,
        tone: "professional",
        bodyCiphertext: Buffer.from("ct"),
        status,
        aiProvider: "anthropic",
        model: "claude-opus-5-5",
      });
      const [target] = await listTrashTargets(db, s.alice.id, [s.inbox.id]);
      expect(target?.sendInProgress, status).toBe(true);
    }
  });
});

describe("setThreadsTrashed", () => {
  it("adds TRASH and removes INBOX, then restores INBOX only for threads with inbound mail", async () => {
    const s = await seed();
    expect(
      await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id, s.bobs.id], true),
    ).toBe(2);
    expect(await labelsOf(s.inbox.id)).toEqual(["TRASH", "UNREAD"]);
    expect(await labelsOf(s.sentOnly.id)).toEqual(["SENT", "TRASH"]);
    expect(await labelsOf(s.bobs.id)).toEqual(["INBOX"]);

    expect(await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id], false)).toBe(2);
    expect(await labelsOf(s.inbox.id)).toEqual(["INBOX", "UNREAD"]);
    expect(await labelsOf(s.sentOnly.id)).toEqual(["SENT"]);
    expect(await setThreadsTrashed(db, s.alice.id, [], true)).toBe(0);
  });

  it("drops trashed threads from every list and from local search", async () => {
    const s = await seed();
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).toContain(s.inbox.id);
    expect((await listSentThreads(db, s.alice.id)).map((t) => t.id)).toContain(s.sentOnly.id);
    expect(await searchThreads(db, s.alice.id, "quarterly")).toHaveLength(2);

    await setThreadsTrashed(db, s.alice.id, [s.inbox.id, s.sentOnly.id], true);
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).not.toContain(s.inbox.id);
    expect(await listSentThreads(db, s.alice.id)).toEqual([]);
    expect(await searchThreads(db, s.alice.id, "quarterly")).toEqual([]);

    // A sync may store Gmail's labels with TRASH next to INBOX: still not in the inbox.
    await db
      .update(threads)
      .set({ providerLabels: ["INBOX", "TRASH"] })
      .where(eq(threads.id, s.inbox.id));
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).not.toContain(s.inbox.id);
  });
});
