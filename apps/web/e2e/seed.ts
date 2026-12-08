import type { InboxCategory } from "@replywise/core";
import { aad, createEncryptor, LocalKeyProvider } from "@replywise/crypto";
import {
  aiCredentials,
  aiUsageEvents,
  createDb,
  mailAccounts,
  messages,
  replyDrafts,
  threadInsights,
  threadSummaries,
  threads,
  userPreferences,
  users,
} from "@replywise/db";
import { GMAIL_SCOPES } from "@replywise/mail";
import { desc, eq } from "drizzle-orm";
import { FAKE_GMAIL_TOKEN } from "./fake-gmail";
import { e2eDatabaseUrl } from "./test-env";

/** Direct DB seeding for e2e: the e2e database (test-env.ts) and the server's LOCAL_KEKS. */
export async function withSeed<T>(
  fn: (seed: {
    aiKey: (
      userEmail: string,
      input?: { hint?: string; status?: "valid" | "invalid" },
    ) => Promise<void>;
    mailbox: (
      userEmail: string,
      overrides?: Partial<typeof mailAccounts.$inferInsert>,
    ) => Promise<string>;
    thread: (
      mailAccountId: string,
      input: {
        subject: string;
        snippet: string;
        unread?: boolean;
        html?: string;
        text?: string;
        from?: string;
        at?: Date;
        labels?: string[];
        replied?: boolean;
        to?: string;
        providerThreadId?: string;
      },
    ) => Promise<string>;
    insight: (
      threadId: string,
      input: {
        category: InboxCategory;
        reasons: string[];
        urgency?: number;
        importance?: number;
        needsReply?: boolean;
      },
    ) => Promise<void>;
    summary: (
      threadId: string,
      input: { status: "pending" | "ready" | "failed"; text?: string; error?: string },
    ) => Promise<void>;
    draft: (
      userEmail: string,
      threadId: string,
      input: {
        status:
          | "pending"
          | "generated"
          | "edited"
          | "saved"
          | "failed"
          | "scheduled"
          | "sending"
          | "sent"
          | "send_failed";
        body?: string;
        error?: string;
        providerDraftId?: string;
        savedAt?: Date;
        saveRequestedAt?: Date;
        sendAt?: Date;
        sentAt?: Date;
      },
    ) => Promise<string>;
    gmailMailbox: (userEmail: string, options?: { grantedScopes?: string[] }) => Promise<string>;
    preferences: (
      userEmail: string,
      input: { prioritization: "ai" | "rules" | "off" },
    ) => Promise<void>;
    usage: (
      userEmail: string,
      task: "classify" | "summarize" | "draft",
      count: number,
    ) => Promise<void>;
  }) => Promise<T>,
): Promise<T> {
  const url = e2eDatabaseUrl();
  const keks = process.env.LOCAL_KEKS;
  if (!keks) throw new Error("LOCAL_KEKS must be set for e2e seeding");
  const { db, close } = createDb(url, { max: 1 });
  const encryptor = createEncryptor(LocalKeyProvider.fromEnv(keks));
  try {
    return await fn({
      async aiKey(userEmail, input) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        await db.insert(aiCredentials).values({
          userId: user.id,
          provider: "anthropic",
          keyCiphertext: await encryptor.encrypt(
            `sk-ant-e2e-${"x".repeat(30)}`,
            aad.aiCredential(user.id, "anthropic"),
          ),
          keyHint: input?.hint ?? "e2e1",
          status: input?.status ?? "valid",
          lastValidatedAt: new Date(),
        });
      },
      async mailbox(userEmail, overrides = {}) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        const [row] = await db
          .insert(mailAccounts)
          .values({
            userId: user.id,
            provider: "gmail",
            emailAddress: `seed-${Date.now()}@gmail.com`,
            tokensCiphertext: Buffer.from("seed"),
            ...overrides,
          })
          .returning({ id: mailAccounts.id });
        if (!row) throw new Error("seed mailbox failed");
        return row.id;
      },
      async thread(mailAccountId, input) {
        const sentAt = input.at ?? new Date();
        const from = input.from ?? "ada@example.com";
        const [thread] = await db
          .insert(threads)
          .values({
            mailAccountId,
            providerThreadId:
              input.providerThreadId ?? `seed-${Math.random().toString(36).slice(2)}`,
            subject: input.subject,
            snippet: input.snippet,
            participants: [{ name: "Ada Lovelace", address: from }],
            lastMessageAt: sentAt,
            messageCount: 1,
            isUnread: input.unread ?? false,
            providerLabels: input.labels ?? (input.unread ? ["INBOX", "UNREAD"] : ["INBOX"]),
          })
          .returning({ id: threads.id });
        if (!thread) throw new Error("seed thread failed");
        const [message] = await db
          .insert(messages)
          .values({
            threadId: thread.id,
            mailAccountId,
            providerMessageId: `seed-${Math.random().toString(36).slice(2)}`,
            fromAddress: { name: "Ada Lovelace", address: from },
            toAddresses: input.to ? [{ name: null, address: input.to }] : [],
            subject: input.subject,
            snippet: input.snippet,
            sentAt,
          })
          .returning({ id: messages.id });
        if (!message) throw new Error("seed message failed");
        if (input.html !== undefined || input.text !== undefined) {
          const body = await encryptor.encrypt(
            JSON.stringify({ text: input.text ?? null, html: input.html ?? null }),
            aad.messageBody(message.id),
          );
          await db
            .update(messages)
            .set({ bodyCiphertext: body, bodyExpiresAt: new Date(Date.now() + 86_400_000) })
            .where(eq(messages.id, message.id));
        }
        if (input.replied) {
          await db.insert(messages).values({
            threadId: thread.id,
            mailAccountId,
            providerMessageId: `seed-${Math.random().toString(36).slice(2)}`,
            fromAddress: { name: "Me", address: "me@example.com" },
            subject: input.subject,
            snippet: "My reply",
            sentAt: new Date(sentAt.getTime() + 60_000),
            isFromUser: true,
          });
        }
        return thread.id;
      },
      async usage(userEmail, task, count) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        await db.insert(aiUsageEvents).values(
          Array.from({ length: count }, () => ({
            userId: user.id,
            mailAccountId: null,
            task,
            aiProvider: "anthropic" as const,
            model: "claude-opus-5-5",
            inputTokens: 1,
            outputTokens: 1,
          })),
        );
      },
      async preferences(userEmail, input) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        await db
          .insert(userPreferences)
          .values({ userId: user.id, prioritization: input.prioritization })
          .onConflictDoUpdate({
            target: userPreferences.userId,
            set: { prioritization: input.prioritization },
          });
      },
      async gmailMailbox(userEmail, options = {}) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        const [row] = await db
          .insert(mailAccounts)
          .values({
            userId: user.id,
            provider: "gmail",
            emailAddress: `seed-${Date.now()}@gmail.com`,
            tokensCiphertext: Buffer.from("pending"),
            lastSyncedAt: new Date(),
            // A fresh M8 connection grants gmail.modify; tests pass fewer scopes for older ones.
            grantedScopes: options.grantedScopes ?? [...GMAIL_SCOPES],
          })
          .returning({ id: mailAccounts.id });
        if (!row) throw new Error("seed gmail mailbox failed");
        // Real, decryptable tokens far from expiry: the web app calls the fake Gmail with them.
        const tokens = {
          accessToken: FAKE_GMAIL_TOKEN,
          refreshToken: "e2e-refresh-token",
          expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
        };
        await db
          .update(mailAccounts)
          .set({
            tokensCiphertext: await encryptor.encrypt(
              JSON.stringify(tokens),
              aad.mailTokens(row.id),
            ),
          })
          .where(eq(mailAccounts.id, row.id));
        return row.id;
      },
      async insight(threadId, input) {
        const [latest] = await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.threadId, threadId))
          .orderBy(desc(messages.sentAt))
          .limit(1);
        if (!latest) throw new Error(`no messages for thread ${threadId}`);
        await db.insert(threadInsights).values({
          threadId,
          category: input.category,
          urgency: input.urgency ?? 3,
          importance: input.importance ?? 3,
          needsReply: input.needsReply ?? false,
          reasons: input.reasons,
          classifiedThroughMessageId: latest.id,
          aiProvider: "anthropic",
          model: "claude-opus-5-5",
          promptVersion: "classify-v1",
        });
      },
      async summary(threadId, input) {
        const [latest] = await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.threadId, threadId))
          .orderBy(desc(messages.sentAt))
          .limit(1);
        if (!latest) throw new Error(`no messages for thread ${threadId}`);
        const values = {
          status: input.status,
          summary: input.text ?? null,
          throughMessageId: input.status === "ready" ? latest.id : null,
          model: "claude-opus-5-5",
          error: input.error ?? null,
          requestedAt: new Date(),
        };
        await db
          .insert(threadSummaries)
          .values({ threadId, ...values })
          .onConflictDoUpdate({ target: threadSummaries.threadId, set: values });
      },
      async draft(userEmail, threadId, input) {
        const [user] = await db.select().from(users).where(eq(users.email, userEmail));
        if (!user) throw new Error(`no user ${userEmail}`);
        const [latest] = await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.threadId, threadId))
          .orderBy(desc(messages.sentAt))
          .limit(1);
        const [row] = await db
          .insert(replyDrafts)
          .values({
            threadId,
            userId: user.id,
            tone: "professional",
            bodyCiphertext: Buffer.from("placeholder"),
            status: input.status,
            forMessageId: latest?.id ?? null,
            error: input.error ?? null,
            providerDraftId: input.providerDraftId ?? null,
            savedAt: input.savedAt ?? null,
            saveRequestedAt: input.saveRequestedAt ?? null,
            sendAt: input.sendAt ?? null,
            sentAt: input.sentAt ?? null,
            aiProvider: "anthropic",
            model: "claude-opus-5-5",
          })
          .returning({ id: replyDrafts.id });
        if (!row) throw new Error("seed draft failed");
        if (input.body !== undefined) {
          await db
            .update(replyDrafts)
            .set({ bodyCiphertext: await encryptor.encrypt(input.body, aad.replyDraft(row.id)) })
            .where(eq(replyDrafts.id, row.id));
        }
        return row.id;
      },
    });
  } finally {
    await close();
  }
}
