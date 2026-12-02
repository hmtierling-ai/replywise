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
import {
  listThreadsPendingClassification,
  saveAiCredential,
  setPrioritization,
  upsertThreadInsight,
} from "./ai";
import { convergeRuleInsights, listRuleCandidates } from "./rules";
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
          hasInbound: true,
        },
        {
          id: s.legacy.id,
          providerThreadId: s.legacy.providerThreadId,
          mailAccountId: s.legacy.mailAccountId,
          provider: "gmail",
          canModify: false,
          sendInProgress: false,
          hasInbound: false,
        },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await listTrashTargets(db, s.alice.id, [])).toEqual([]);
    // A Sent-only thread never was in the inbox: Undo does not re-add INBOX for it.
    const [sentOnly] = await listTrashTargets(db, s.alice.id, [s.sentOnly.id]);
    expect(sentOnly?.hasInbound).toBe(false);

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

    // One message trashed in Gmail: the thread keeps INBOX next to TRASH and stays visible,
    // as it does in Gmail.
    await db
      .update(threads)
      .set({ providerLabels: ["INBOX", "TRASH"] })
      .where(eq(threads.id, s.inbox.id));
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).toContain(s.inbox.id);
    expect((await searchThreads(db, s.alice.id, "quarterly")).map((t) => t.id)).toEqual([
      s.inbox.id,
    ]);

    // Trashed in Gmail as a whole (TRASH without INBOX): hidden.
    await db
      .update(threads)
      .set({ providerLabels: ["TRASH", "UNREAD"] })
      .where(eq(threads.id, s.inbox.id));
    expect((await listInboxThreads(db, s.alice.id)).map((t) => t.id)).not.toContain(s.inbox.id);
    expect(await searchThreads(db, s.alice.id, "quarterly")).toEqual([]);
  });

  it("untrash leaves threads that are not in Trash alone", async () => {
    const s = await seed();
    const archived = await insertThread(db, s.box.id, { providerLabels: ["IMPORTANT"] });
    await insertMessage(db, archived.id, s.box.id);
    expect(await setThreadsTrashed(db, s.alice.id, [archived.id, s.inbox.id], false)).toBe(0);
    expect(await labelsOf(archived.id)).toEqual(["IMPORTANT"]);
    expect(await labelsOf(s.inbox.id)).toEqual(["INBOX", "UNREAD"]);
  });
});

describe("scans", () => {
  it("skip fully trashed threads and keep partly trashed ones", async () => {
    const user = await insertUser(db);
    const box = await insertMailAccount(db, user.id);
    await saveAiCredential(db, {
      userId: user.id,
      keyCiphertext: Buffer.from("ct"),
      keyHint: "abcd",
      status: "valid",
      lastValidatedAt: new Date(),
    });
    await setPrioritization(db, user.id, "ai");
    const make = async (labels: string[]) => {
      const t = await insertThread(db, box.id, { providerLabels: labels });
      const m = await insertMessage(db, t.id, box.id);
      return { id: t.id, messageId: m.id };
    };
    const trashed = await make(["TRASH", "UNREAD"]);
    const partly = await make(["INBOX", "TRASH"]);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    expect((await listThreadsPendingClassification(db, since)).map((r) => r.threadId)).toEqual([
      partly.id,
    ]);
    expect(
      (await listRuleCandidates(db, user.id, { threadIds: null, limit: 10 })).map(
        (r) => r.threadId,
      ),
    ).toEqual([partly.id]);

    await setPrioritization(db, user.id, "rules");
    for (const t of [trashed, partly]) {
      await upsertThreadInsight(db, {
        threadId: t.id,
        category: "low_priority",
        urgency: 1,
        importance: 1,
        needsReply: false,
        reasons: ["Newsletter."],
        classifiedThroughMessageId: t.messageId,
        aiProvider: "anthropic",
        model: "claude-haiku-5-5",
        promptVersion: "classify-v1",
      });
    }
    expect(await convergeRuleInsights(db)).toEqual({ users: 1, threads: 1 });
  });
});
