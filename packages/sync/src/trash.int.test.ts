import { GMAIL_MODIFY_SCOPE } from "@replywise/core";
import { type Db, mailAccounts, replyDrafts, threads } from "@replywise/db";
import {
  insertMailAccount,
  insertMessage,
  insertThread,
  insertUser,
  resetTestDb,
  setupTestDb,
} from "@replywise/db/testing";
import { type GmailModifyApi, ProviderHttpError } from "@replywise/mail";
import { completeConnect, startConnect } from "@replywise/mailbox";
import {
  createFakeProvider,
  FAKE_REQUIRED_SCOPES,
  testEncryptor,
} from "@replywise/mailbox/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { moveThreads, type TrashDeps } from "./trash";

const T0 = new Date("2026-12-01T12:00:00Z");
let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

function fakeModify(failures: Record<string, Error> = {}) {
  const calls: string[] = [];
  const factory = (_token: string): GmailModifyApi => ({
    async trashThread(id) {
      calls.push(`trash:${id}`);
      const failure = failures[id];
      if (failure) throw failure;
    },
    async untrashThread(id) {
      calls.push(`untrash:${id}`);
      const failure = failures[id];
      if (failure) throw failure;
    },
  });
  return { factory, calls };
}

async function connected(grantedScopes = [...FAKE_REQUIRED_SCOPES, GMAIL_MODIFY_SCOPE]) {
  const provider = createFakeProvider("gmail", { email: "me@gmail.com", grantedScopes });
  const base = {
    db,
    encryptor: testEncryptor(),
    providers: { gmail: provider.provider },
    now: () => T0,
  };
  const user = await insertUser(db);
  const url = await startConnect(base, {
    userId: user.id,
    provider: "gmail",
    redirectUri: "http://cb",
  });
  const state = new URL(url).searchParams.get("state") ?? "";
  const { mailAccountId } = await completeConnect(base, {
    userId: user.id,
    provider: "gmail",
    code: "c",
    state,
    redirectUri: "http://cb",
  });
  return { base, userId: user.id, mailAccountId };
}

async function thread(
  mailAccountId: string,
  providerThreadId: string,
  labels: string[] = ["INBOX"],
  fromUser = false,
) {
  const t = await insertThread(db, mailAccountId, { providerThreadId, providerLabels: labels });
  await insertMessage(db, t.id, mailAccountId, { isFromUser: fromUser });
  return t.id;
}

const labelsOf = async (id: string) =>
  (await db.select({ labels: threads.providerLabels }).from(threads).where(eq(threads.id, id)))[0]
    ?.labels;

describe("moveThreads", () => {
  it("moves the user's threads to Trash in Gmail and relabels them locally", async () => {
    const { base, userId, mailAccountId } = await connected();
    const a = await thread(mailAccountId, "g1");
    const b = await thread(mailAccountId, "g2", ["INBOX", "UNREAD"]);
    const gmail = fakeModify();
    const deps: TrashDeps = { ...base, gmailModify: gmail.factory };

    const outcome = await moveThreads(deps, { userId, threadIds: [a, b, a], direction: "trash" });

    expect(outcome).toEqual({ done: [a, b], failed: [], mailAccountIds: [mailAccountId] });
    expect(gmail.calls.sort()).toEqual(["trash:g1", "trash:g2"]);
    expect(await labelsOf(a)).toEqual(["TRASH"]);
    expect(await labelsOf(b)).toEqual(["TRASH", "UNREAD"]);
  });

  it("refuses other users' threads and mailboxes without gmail.modify, without calling Gmail", async () => {
    const { base, userId } = await connected();
    const legacyBox = await insertMailAccount(db, userId, { grantedScopes: FAKE_REQUIRED_SCOPES });
    const legacy = await thread(legacyBox.id, "old1");
    const bob = await insertUser(db);
    const bobBox = await insertMailAccount(db, bob.id, { grantedScopes: [GMAIL_MODIFY_SCOPE] });
    const bobs = await thread(bobBox.id, "b1");
    const missing = "99999999-9999-4999-8999-999999999999";
    const gmail = fakeModify();

    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [legacy, bobs, missing], direction: "trash" },
    );

    expect(outcome).toEqual({
      done: [],
      failed: [
        { id: legacy, code: "not_allowed" },
        { id: bobs, code: "not_allowed" },
        { id: missing, code: "not_allowed" },
      ],
      mailAccountIds: [],
    });
    expect(gmail.calls).toEqual([]);
    expect(await labelsOf(bobs)).toEqual(["INBOX"]);
  });

  it("refuses to trash a thread whose reply is scheduled or sending", async () => {
    const { base, userId, mailAccountId } = await connected();
    const t = await thread(mailAccountId, "g1");
    await db.insert(replyDrafts).values({
      threadId: t,
      userId,
      tone: "professional",
      bodyCiphertext: Buffer.from("ct"),
      status: "scheduled",
      aiProvider: "anthropic",
      model: "claude-opus-5-5",
    });
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [t], direction: "trash" },
    );
    expect(outcome.failed).toEqual([{ id: t, code: "send_in_progress" }]);
    expect(gmail.calls).toEqual([]);
    expect(await labelsOf(t)).toEqual(["INBOX"]);
  });

  it("maps Gmail failures to fixed codes and relabels only the threads Gmail moved", async () => {
    const { base, userId, mailAccountId } = await connected();
    const ok = await thread(mailAccountId, "g1");
    const limited = await thread(mailAccountId, "g2");
    const broken = await thread(mailAccountId, "g3");
    const revoked = await thread(mailAccountId, "g4");
    const gmail = fakeModify({
      g2: new ProviderHttpError(429, "/gmail/v1/users/me/threads/g2/trash", true),
      g3: new ProviderHttpError(500, "/gmail/v1/users/me/threads/g3/trash"),
      g4: new ProviderHttpError(401, "/gmail/v1/users/me/threads/g4/trash"),
    });
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [ok, limited, broken, revoked], direction: "trash" },
    );
    expect(outcome.done).toEqual([ok]);
    expect(outcome.failed).toEqual([
      { id: limited, code: "rate_limited" },
      { id: broken, code: "gmail_error" },
      { id: revoked, code: "needs_reauth" },
    ]);
    expect(await labelsOf(ok)).toEqual(["TRASH"]);
    expect(await labelsOf(limited)).toEqual(["INBOX"]);
  });

  it("asks for reconnection when the mailbox needs it, without calling Gmail", async () => {
    const { base, userId, mailAccountId } = await connected();
    const t = await thread(mailAccountId, "g1");
    await db
      .update(mailAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(mailAccounts.id, mailAccountId));
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [t], direction: "trash" },
    );
    expect(outcome.failed).toEqual([{ id: t, code: "needs_reauth" }]);
    expect(gmail.calls).toEqual([]);
  });

  it("untrashes: removes TRASH and restores INBOX only for threads with inbound mail", async () => {
    const { base, userId, mailAccountId } = await connected();
    const inbound = await thread(mailAccountId, "g1", ["TRASH", "UNREAD"]);
    const sentOnly = await thread(mailAccountId, "g2", ["SENT", "TRASH"], true);
    const gmail = fakeModify();
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [inbound, sentOnly], direction: "untrash" },
    );
    expect(outcome.done).toEqual([inbound, sentOnly]);
    expect(gmail.calls.sort()).toEqual(["untrash:g1", "untrash:g2"]);
    expect(await labelsOf(inbound)).toEqual(["INBOX", "UNREAD"]);
    expect(await labelsOf(sentOnly)).toEqual(["SENT"]);
  });
});
