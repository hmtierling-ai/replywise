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
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { moveThreads, type TrashDeps } from "./trash";

const T0 = new Date("2026-12-01T12:00:00Z");
let db: Db;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await setupTestDb());
  // A leftover from an aborted run would make every trash fail.
  await db.execute(sql`alter table threads drop constraint if exists f2_fail`);
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

function fakeModify(
  failures: Record<string, Error> = {},
  modifyFailures: Record<string, Error> = {},
) {
  const calls: string[] = [];
  const factory = (_token: string): GmailModifyApi => ({
    async modifyThreadLabels(id, labels) {
      const add = (labels.addLabelIds ?? []).join(",");
      const remove = (labels.removeLabelIds ?? []).join(",");
      calls.push(`modify:${id}:+${add}:-${remove}`);
      const failure = modifyFailures[id];
      if (failure) throw failure;
    },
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
    // Gmail's untrash may leave the thread out of the inbox: INBOX is re-added for inbound mail.
    expect(gmail.calls.indexOf("untrash:g1")).toBeLessThan(
      gmail.calls.indexOf("modify:g1:+INBOX:-"),
    );
    expect(gmail.calls.sort()).toEqual(["modify:g1:+INBOX:-", "untrash:g1", "untrash:g2"]);
    expect(await labelsOf(inbound)).toEqual(["INBOX", "UNREAD"]);
    expect(await labelsOf(sentOnly)).toEqual(["SENT"]);
  });

  it("re-adds INBOX neither when trashing nor after Gmail refused the untrash", async () => {
    const { base, userId, mailAccountId } = await connected();
    const a = await thread(mailAccountId, "g1");
    const b = await thread(mailAccountId, "g2", ["TRASH"]);
    const gmail = fakeModify({ g2: new ProviderHttpError(500, "/gmail/v1/users/me/threads/g2") });
    const deps: TrashDeps = { ...base, gmailModify: gmail.factory };
    await moveThreads(deps, { userId, threadIds: [a], direction: "trash" });
    await moveThreads(deps, { userId, threadIds: [b], direction: "untrash" });
    expect(gmail.calls).toEqual(["trash:g1", "untrash:g2"]);
  });

  it("treats a failed INBOX re-add as a failed untrash, with the same codes", async () => {
    const { base, userId, mailAccountId } = await connected();
    const ok = await thread(mailAccountId, "g1", ["TRASH"]);
    const limited = await thread(mailAccountId, "g2", ["TRASH"]);
    const revoked = await thread(mailAccountId, "g3", ["TRASH"]);
    const gmail = fakeModify(
      {},
      {
        g2: new ProviderHttpError(429, "/gmail/v1/users/me/threads/g2/modify", true),
        g3: new ProviderHttpError(403, "/gmail/v1/users/me/threads/g3/modify"),
      },
    );
    const outcome = await moveThreads(
      { ...base, gmailModify: gmail.factory },
      { userId, threadIds: [ok, limited, revoked], direction: "untrash" },
    );
    expect(outcome).toEqual({
      done: [ok],
      failed: [
        { id: limited, code: "rate_limited" },
        { id: revoked, code: "needs_reauth" },
      ],
      mailAccountIds: [mailAccountId],
    });
    expect(await labelsOf(ok)).toEqual(["INBOX"]);
    expect(await labelsOf(limited)).toEqual(["TRASH"]);
  });

  it("still reports done when the local relabel fails after Gmail moved the threads", async () => {
    const { base, userId, mailAccountId } = await connected();
    const t = await thread(mailAccountId, "g1");
    const gmail = fakeModify();
    const warnings: Array<{ fields: Record<string, unknown>; message: string }> = [];
    const logger = {
      warn: (fields: Record<string, unknown>, message: string) => {
        warnings.push({ fields, message });
      },
    };
    await db.execute(
      sql`alter table threads add constraint f2_fail check (not provider_labels @> array['TRASH']::text[]) not valid`,
    );
    try {
      const outcome = await moveThreads(
        { ...base, gmailModify: gmail.factory, logger },
        { userId, threadIds: [t], direction: "trash" },
      );
      expect(outcome).toEqual({ done: [t], failed: [], mailAccountIds: [mailAccountId] });
    } finally {
      await db.execute(sql`alter table threads drop constraint if exists f2_fail`);
    }
    expect(gmail.calls).toEqual(["trash:g1"]);
    expect(await labelsOf(t)).toEqual(["INBOX"]);
    expect(warnings).toEqual([
      {
        fields: { direction: "trash", threadIds: [t], error: { name: expect.any(String) } },
        message: "trash relabel failed",
      },
    ]);
  });
});
