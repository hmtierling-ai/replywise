import type { AiTask } from "@replywise/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { aiUsageEvents, replyDrafts, threadSummaries } from "../schema/ai";
import { insertMailAccount, insertThread, insertUser, resetTestDb, setupTestDb } from "../testing";
import { countAiRequests } from "./ai-limits";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

const NOW = new Date("2026-11-30T12:00:00Z");
const MIN = 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

async function usage(userId: string, task: AiTask, createdAt: Date) {
  await db.insert(aiUsageEvents).values({
    userId,
    mailAccountId: null,
    task,
    aiProvider: "anthropic",
    model: "claude-opus-5-5",
    inputTokens: 1,
    outputTokens: 1,
    createdAt,
  });
}

describe("countAiRequests", () => {
  it("counts one user's usage of one task in the rolling hour", async () => {
    const alice = await insertUser(db);
    const bob = await insertUser(db);
    await usage(alice.id, "summarize", at(-10 * MIN));
    await usage(alice.id, "summarize", at(-59 * MIN));
    await usage(alice.id, "summarize", at(-61 * MIN)); // outside the window
    await usage(alice.id, "draft", at(-5 * MIN));
    await usage(bob.id, "summarize", at(-5 * MIN));
    expect(await countAiRequests(db, alice.id, "summarize", NOW)).toBe(2);
    expect(await countAiRequests(db, alice.id, "draft", NOW)).toBe(1);
    expect(await countAiRequests(db, alice.id, "classify", NOW)).toBe(0);
    expect(await countAiRequests(db, bob.id, "summarize", NOW)).toBe(1);
  });

  it("adds fresh in-flight summaries and drafts, never stale, finished or foreign ones", async () => {
    const alice = await insertUser(db);
    const bob = await insertUser(db);
    const box = await insertMailAccount(db, alice.id);
    const bobBox = await insertMailAccount(db, bob.id);
    const t1 = await insertThread(db, box.id);
    const t2 = await insertThread(db, box.id);
    const t3 = await insertThread(db, box.id);
    const bobThread = await insertThread(db, bobBox.id);
    await db.insert(threadSummaries).values([
      { threadId: t1.id, status: "pending", requestedAt: at(-1 * MIN) },
      { threadId: t2.id, status: "pending", requestedAt: at(-10 * MIN) }, // stale (> 5 min)
      { threadId: t3.id, status: "ready", requestedAt: at(-1 * MIN) },
      { threadId: bobThread.id, status: "pending", requestedAt: at(-1 * MIN) },
    ]);
    const draft = (status: "pending" | "generated", createdAt: Date) => ({
      threadId: t1.id,
      userId: alice.id,
      tone: "professional" as const,
      bodyCiphertext: Buffer.from("b"),
      status,
      aiProvider: "anthropic" as const,
      model: "claude-opus-5-5",
      createdAt,
    });
    await db
      .insert(replyDrafts)
      .values([
        draft("pending", at(-1 * MIN)),
        draft("pending", at(-10 * MIN)),
        draft("generated", at(-1 * MIN)),
      ]);
    await usage(alice.id, "summarize", at(-2 * MIN));
    expect(await countAiRequests(db, alice.id, "summarize", NOW)).toBe(2);
    expect(await countAiRequests(db, alice.id, "draft", NOW)).toBe(1);
    expect(await countAiRequests(db, alice.id, "classify", NOW)).toBe(0);
    expect(await countAiRequests(db, bob.id, "summarize", NOW)).toBe(1);
    expect(await countAiRequests(db, bob.id, "draft", NOW)).toBe(0);
  });
});
