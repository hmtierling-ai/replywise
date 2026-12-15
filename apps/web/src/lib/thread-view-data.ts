import { pickReplyTarget, replySubject } from "@replywise/core";
import { aad } from "@replywise/crypto";
import {
  getAiCredentialSummary,
  getSummary,
  getThreadInsight,
  getWritingPreferences,
  listDraftsForThread,
  PENDING_STALE_MS,
  RESENDABLE_FAILURES,
  SAVE_STALE_MS,
} from "@replywise/db";
import { loadThreadForUser } from "@replywise/sync";
import { connection } from "next/server";
import type { ComponentProps } from "react";
import type { DraftView } from "@/components/thread/reply-composer";
import type { ThreadView } from "@/components/thread/thread-view";
import { getEncryptor } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { isOlderThan } from "@/lib/stale";
import { getSyncDeps } from "@/lib/sync";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ThreadViewData = Omit<ComponentProps<typeof ThreadView>, "variant" | "nextThreadId">;

export async function loadThreadViewProps(
  userId: string,
  threadId: string,
): Promise<ThreadViewData | null> {
  if (!UUID.test(threadId)) return null;
  const view = await loadThreadForUser(getSyncDeps(), userId, threadId);
  if (!view) return null;
  const db = getDb();
  const [insight, summary, draftRows, prefs, credential] = await Promise.all([
    getThreadInsight(db, view.id),
    getSummary(db, view.id),
    listDraftsForThread(db, userId, view.id),
    getWritingPreferences(db, userId),
    getAiCredentialSummary(db, userId),
  ]);
  await connection();
  const now = new Date();
  const encryptor = getEncryptor();
  const sendable = view.mailbox.provider === "gmail";
  const recipient = (address: { name: string | null; address: string }) =>
    address.name ? `${address.name} <${address.address}>` : address.address;
  const drafts: DraftView[] = await Promise.all(
    draftRows
      .filter((d) => d.status !== "discarded")
      .map(async (d) => {
        const status = d.status as DraftView["status"];
        // Pending drafts hold a placeholder and failed drafts may too: never decrypt them.
        let body: string | null = null;
        let unreadable = false;
        if (status !== "pending" && status !== "failed") {
          try {
            body = await encryptor.decryptString(d.bodyCiphertext, aad.replyDraft(d.id));
          } catch {
            unreadable = true;
          }
        }
        return {
          id: d.id,
          status,
          body,
          unreadable,
          stuck: status === "pending" && isOlderThan(d.createdAt, now, PENDING_STALE_MS),
          error: d.error,
          providerDraftId: d.providerDraftId,
          saving: d.saveRequestedAt !== null && !isOlderThan(d.saveRequestedAt, now, SAVE_STALE_MS),
          savedAt: d.savedAt,
          sendAt: d.sendAt,
          sentAt: d.sentAt,
          sendPreview: (() => {
            // Same target rule as the worker (pickReplyTarget), computed server-side.
            const target = sendable ? pickReplyTarget(view.messages, d.forMessageId) : null;
            return target
              ? { to: recipient(target.from), subject: replySubject(view.subject) }
              : null;
          })(),
          canResend:
            status === "send_failed" &&
            (RESENDABLE_FAILURES as readonly string[]).includes(d.error ?? ""),
        };
      }),
  );
  const summaryStuck =
    summary?.status === "pending" && isOlderThan(summary.requestedAt, now, PENDING_STALE_MS);
  const pending =
    (summary?.status === "pending" && !summaryStuck) ||
    drafts.some(
      (d) =>
        (d.status === "pending" && !d.stuck) ||
        d.saving ||
        d.status === "scheduled" ||
        d.status === "sending",
    );
  return {
    view,
    insight,
    summary,
    summaryStuck,
    drafts,
    defaultTone: prefs.defaultTone,
    hasValidKey: credential?.status === "valid",
    pending,
    now,
  };
}
