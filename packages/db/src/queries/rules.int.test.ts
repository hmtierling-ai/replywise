import {
  deriveCategory,
  type EmailAddress,
  knownCorrespondentReason,
  RULE_REASONS,
} from "@replywise/core";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "../testing";
import {
  getPrioritization,
  getThreadInsight,
  markThreadAnswered,
  setPrioritization,
  upsertThreadInsight,
} from "./ai";
import {
  applyRuleInsights,
  convergeRuleInsights,
  listKnownCorrespondents,
  switchPrioritization,
} from "./rules";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

const ME = "me@gmail.com";
const me: EmailAddress = { name: null, address: ME };
const ada: EmailAddress = { name: "Ada", address: "ada@client.com" };
const T = new Date("2026-12-01T10:00:00Z");

async function mailbox() {
  const user = await insertUser(db);
  const box = await insertMailAccount(db, user.id, { emailAddress: ME });
  return { userId: user.id, boxId: box.id };
}

async function thread(
  boxId: string,
  input: {
    labels?: string[];
    from?: EmailAddress;
    to?: EmailAddress[];
    cc?: EmailAddress[];
    subject?: string;
    fromUser?: boolean;
  } = {},
) {
  const subject = input.subject ?? "Hello";
  const t = await insertThread(db, boxId, {
    providerLabels: input.labels ?? ["INBOX"],
    lastMessageAt: T,
    subject,
  });
  const m = await insertMessage(db, t.id, boxId, {
    fromAddress: input.from ?? ada,
    toAddresses: input.to ?? [me],
    ccAddresses: input.cc ?? [],
    subject,
    sentAt: T,
    isFromUser: input.fromUser ?? false,
  });
  return { threadId: t.id, messageId: m.id };
}

const aiInsight = (threadId: string, messageId: string) => ({
  threadId,
  category: "low_priority" as const,
  urgency: 1,
  importance: 1,
  needsReply: false,
  reasons: ["Newsletter."],
  classifiedThroughMessageId: messageId,
  aiProvider: "anthropic" as const,
  model: "claude-haiku-5-5",
  promptVersion: "classify-v1",
});

describe("applyRuleInsights", () => {
  it("scores INBOX threads that are not Other and whose newest message is inbound", async () => {
    const { userId, boxId } = await mailbox();
    const direct = await thread(boxId);
    const flagged = await thread(boxId, { labels: ["IMPORTANT", "INBOX"], to: [], cc: [me] });
    const promo = await thread(boxId, { labels: ["CATEGORY_PROMOTIONS", "INBOX"] });
    const archived = await thread(boxId, { labels: [] });
    // A different sender: replying to Ada would make her a known correspondent of this mailbox.
    const bo: EmailAddress = { name: "Bo", address: "bo@client.com" };
    const replied = await thread(boxId, { from: bo });
    await insertMessage(db, replied.threadId, boxId, {
      fromAddress: me,
      toAddresses: [bo],
      sentAt: new Date(T.getTime() + 60_000),
      isFromUser: true,
    });

    expect(await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true })).toBe(2);

    expect(await getThreadInsight(db, direct.threadId)).toMatchObject({
      category: "needs_reply",
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
      classifiedThroughMessageId: direct.messageId,
      source: "rules",
      model: "rules",
    });
    expect(await getThreadInsight(db, flagged.threadId)).toMatchObject({
      category: "important",
      needsReply: false,
      reasons: [RULE_REASONS.gmailImportant],
    });
    for (const skipped of [promo, archived, replied]) {
      expect(await getThreadInsight(db, skipped.threadId)).toBeNull();
    }
  });

  it("recognises a sender the user has written to, in the same mailbox only", async () => {
    const { userId, boxId } = await mailbox();
    const other = await mailbox();
    const incoming = await thread(boxId);
    // The user's own earlier mail to Ada, in a Sent-only thread of the same mailbox.
    await thread(boxId, {
      labels: ["SENT"],
      from: me,
      to: [{ name: "Ada", address: "ADA@client.com" }],
      fromUser: true,
    });
    // Another user writing to Ada must not count.
    await thread(other.boxId, { labels: ["SENT"], from: me, to: [ada], fromUser: true });

    expect([...(await listKnownCorrespondents(db, boxId, ["Ada@Client.com", "bo@x.com"]))]).toEqual(
      ["ada@client.com"],
    );
    expect(await listKnownCorrespondents(db, boxId, [])).toEqual(new Set());
    await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true });
    expect(await getThreadInsight(db, incoming.threadId)).toMatchObject({
      category: "important",
      needsReply: true,
      reasons: [knownCorrespondentReason("Ada")],
    });
  });

  it("matches a known sender whose stored address has stray spaces or capitals", async () => {
    const { userId, boxId } = await mailbox();
    const incoming = await thread(boxId, { from: { name: "Ada", address: " Ada@Client.com " } });
    await thread(boxId, { labels: ["SENT"], from: me, to: [ada], fromUser: true });

    await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true });
    expect(await getThreadInsight(db, incoming.threadId)).toMatchObject({
      category: "important",
      reasons: [knownCorrespondentReason("Ada")],
    });
  });

  it("keeps a current AI insight unless told to overwrite, and always replaces a stale one", async () => {
    const { userId, boxId } = await mailbox();
    // overwriteAi only applies to owners whose row says Rules (no row means AI).
    await setPrioritization(db, userId, "rules");
    const t = await thread(boxId);
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));

    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: false });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "ai",
      category: "low_priority",
    });

    const newer = await insertMessage(db, t.threadId, boxId, {
      fromAddress: ada,
      toAddresses: [me],
      sentAt: new Date(T.getTime() + 60_000),
    });
    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: false });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
      classifiedThroughMessageId: newer.id,
    });

    await upsertThreadInsight(db, aiInsight(t.threadId, newer.id));
    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: true });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "rules" });
  });

  it("limits a run to the given thread ids and to the user's own threads", async () => {
    const { userId, boxId } = await mailbox();
    const bob = await mailbox();
    const a = await thread(boxId);
    const b = await thread(boxId);
    const bobs = await thread(bob.boxId);
    expect(
      await applyRuleInsights(db, {
        userId,
        threadIds: [a.threadId, bobs.threadId],
        overwriteAi: true,
      }),
    ).toBe(1);
    expect(await getThreadInsight(db, b.threadId)).toBeNull();
    expect(await getThreadInsight(db, bobs.threadId)).toBeNull();
    expect(await applyRuleInsights(db, { userId, threadIds: [], overwriteAi: true })).toBe(0);
  });
});

describe("switchPrioritization", () => {
  it("re-scores AI rows when switching to rules and leaves them when switching to ai", async () => {
    const { userId, boxId } = await mailbox();
    const t = await thread(boxId);
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));

    expect(await switchPrioritization(db, userId, "ai")).toBe(0);
    expect(await getPrioritization(db, userId)).toBe("ai");
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "ai" });

    expect(await switchPrioritization(db, userId, "rules")).toBe(1);
    expect(await getPrioritization(db, userId)).toBe("rules");
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
    });
  });

  it("only saves the preference when switching to off, leaving insights as they are", async () => {
    const { userId, boxId } = await mailbox();
    const t = await thread(boxId);
    const ruled = await thread(boxId);
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));
    await setPrioritization(db, userId, "rules");
    await applyRuleInsights(db, { userId, threadIds: [ruled.threadId], overwriteAi: true });

    expect(await switchPrioritization(db, userId, "off")).toBe(0);
    expect(await getPrioritization(db, userId)).toBe("off");
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "ai" });
    expect(await getThreadInsight(db, ruled.threadId)).toMatchObject({ source: "rules" });
  });
});

describe("markThreadAnswered on rule rows", () => {
  it("clears needsReply and keeps the category deriveCategory gives", async () => {
    const { userId, boxId } = await mailbox();
    const urgent = await thread(boxId, { subject: "ASAP please" });
    const important = await thread(boxId, { labels: ["IMPORTANT", "INBOX"] });
    const needsReply = await thread(boxId);
    await setPrioritization(db, userId, "rules");
    await applyRuleInsights(db, { userId, threadIds: null, overwriteAi: true });
    for (const t of [urgent, important, needsReply]) await markThreadAnswered(db, t.threadId);
    const expected = [
      [urgent, { urgency: 4, importance: 4 }],
      [important, { urgency: 2, importance: 4 }],
      [needsReply, { urgency: 2, importance: 3 }],
    ] as const;
    for (const [t, scores] of expected) {
      expect(await getThreadInsight(db, t.threadId)).toMatchObject({
        needsReply: false,
        category: deriveCategory({ ...scores, needsReply: false }),
      });
    }
  });
});

describe("AI users keep their AI insight for the same message", () => {
  it("never overwrites a current AI row, even when told to, but replaces a stale one", async () => {
    const { userId, boxId } = await mailbox();
    const t = await thread(boxId);
    await setPrioritization(db, userId, "ai");
    await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));

    expect(
      await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: true }),
    ).toBe(1);
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "ai",
      category: "low_priority",
      classifiedThroughMessageId: t.messageId,
    });

    const newer = await insertMessage(db, t.threadId, boxId, {
      fromAddress: ada,
      toAddresses: [me],
      sentAt: new Date(T.getTime() + 60_000),
    });
    await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: true });
    expect(await getThreadInsight(db, t.threadId)).toMatchObject({
      source: "rules",
      classifiedThroughMessageId: newer.id,
    });
  });

  it("keeps a current AI row for users without a preferences row (AI by default) and on Off", async () => {
    const noRow = await mailbox();
    const off = await mailbox();
    await setPrioritization(db, off.userId, "off");
    for (const { userId, boxId } of [noRow, off]) {
      const t = await thread(boxId);
      await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));
      await applyRuleInsights(db, { userId, threadIds: [t.threadId], overwriteAi: true });
      expect(await getThreadInsight(db, t.threadId)).toMatchObject({
        source: "ai",
        classifiedThroughMessageId: t.messageId,
      });
    }
  });
});

describe("convergeRuleInsights", () => {
  it("re-scores AI rows of rules users only; AI, Off and missing-row (AI) users keep theirs", async () => {
    const rulesUser = await mailbox();
    const defaultUser = await mailbox();
    const aiUser = await mailbox();
    const offUser = await mailbox();
    await setPrioritization(db, rulesUser.userId, "rules");
    await setPrioritization(db, aiUser.userId, "ai");
    await setPrioritization(db, offUser.userId, "off");
    const r = await thread(rulesUser.boxId);
    const d = await thread(defaultUser.boxId);
    const a = await thread(aiUser.boxId);
    const o = await thread(offUser.boxId);
    for (const t of [r, d, a, o]) {
      await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));
    }

    expect(await convergeRuleInsights(db)).toEqual({ users: 1, threads: 1 });

    expect(await getThreadInsight(db, r.threadId)).toMatchObject({
      source: "rules",
      category: "needs_reply",
    });
    for (const t of [d, a, o]) {
      expect(await getThreadInsight(db, t.threadId)).toMatchObject({ source: "ai" });
    }
    expect(await convergeRuleInsights(db)).toEqual({ users: 0, threads: 0 });
  });

  it("skips AI rows rules cannot score and honours the limit, newest first", async () => {
    const { userId, boxId } = await mailbox();
    await setPrioritization(db, userId, "rules");
    const later = new Date(T.getTime() + 60_000);
    const older = await thread(boxId);
    const newest = await thread(boxId);
    await db.execute(
      sql`update threads set last_message_at = ${later.toISOString()}::timestamptz where id = ${newest.threadId}`,
    );
    const answered = await thread(boxId);
    for (const t of [older, newest, answered]) {
      await upsertThreadInsight(db, aiInsight(t.threadId, t.messageId));
    }
    // Answered last: not a rule candidate, so it must not be picked (or it would block the batch).
    await insertMessage(db, answered.threadId, boxId, {
      fromAddress: me,
      toAddresses: [ada],
      sentAt: later,
      isFromUser: true,
    });
    await db.execute(
      sql`update threads set last_message_at = ${new Date(T.getTime() + 120_000).toISOString()}::timestamptz where id = ${answered.threadId}`,
    );

    expect(await convergeRuleInsights(db, { limit: 1 })).toEqual({ users: 1, threads: 1 });
    expect(await getThreadInsight(db, newest.threadId)).toMatchObject({ source: "rules" });
    expect(await getThreadInsight(db, older.threadId)).toMatchObject({ source: "ai" });
    expect(await convergeRuleInsights(db, { limit: 1 })).toEqual({ users: 1, threads: 1 });
    expect(await getThreadInsight(db, older.threadId)).toMatchObject({ source: "rules" });
    expect(await getThreadInsight(db, answered.threadId)).toMatchObject({ source: "ai" });
    expect(await convergeRuleInsights(db)).toEqual({ users: 0, threads: 0 });
  });
});
