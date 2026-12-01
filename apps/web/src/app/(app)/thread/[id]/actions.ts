"use server";

import { AI_HOURLY_LIMITS, DEFAULT_AI_MODELS, REPLY_TONES, type ReplyTone } from "@replywise/core";
import { aad } from "@replywise/crypto";
import {
  countAiRequests,
  createPendingDraft,
  discardDraft,
  failDraft,
  failDraftSave,
  failSummary,
  getAiCredentialSummary,
  getDraftForUser,
  getWritingPreferences,
  hasActiveSend,
  hasFreshPendingDraft,
  latestInboundMessageId,
  requestDraftSave,
  requestSummary,
  threadBelongsToUser,
  updateDraftBody,
} from "@replywise/db";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getEncryptor } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { normalizeBody } from "@/lib/draft-body";
import { AI_ACTION_IDLE, type AiActionState } from "@/lib/draft-messages";
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
import { getQueue } from "@/lib/queue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_INSTRUCTIONS = 2_000;

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

async function ownedThread(userId: string, formData: FormData): Promise<string | null> {
  const threadId = field(formData, "threadId");
  if (!UUID.test(threadId)) return null;
  return (await threadBelongsToUser(getDb(), userId, threadId)) ? threadId : null;
}

async function hasValidKey(userId: string): Promise<boolean> {
  return (await getAiCredentialSummary(getDb(), userId))?.status === "valid";
}

/** Per-user hourly AI limit (spec M7a §2), checked before anything is written or enqueued. */
async function overAiLimit(userId: string, task: "summarize" | "draft"): Promise<boolean> {
  return (await countAiRequests(getDb(), userId, task, new Date())) >= AI_HOURLY_LIMITS[task];
}

export async function summarizeThreadAction(formData: FormData): Promise<AiActionState> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  if (!threadId || !(await hasValidKey(user.id))) return AI_ACTION_IDLE;
  if (await overAiLimit(user.id, "summarize")) return { error: "ai_rate_limited" };
  const now = new Date();
  // False while a fresh pending request exists: no second paid call.
  if (await requestSummary(getDb(), threadId, now)) {
    try {
      await getQueue().enqueue(
        "thread.summarize",
        { threadId },
        { jobId: `summarize_${threadId}_${now.getTime()}` },
      );
    } catch (error) {
      // Nothing may stay pending without a job (spec M7a §4); the failed row shows the copy.
      getLogger().warn({ threadId, error: errorFields(error) }, "summary not enqueued");
      await failSummary(getDb(), threadId, "queue_unavailable");
      revalidatePath(`/thread/${threadId}`);
      return { error: "queue_unavailable" };
    }
  }
  revalidatePath(`/thread/${threadId}`);
  return AI_ACTION_IDLE;
}

export async function generateDraftAction(formData: FormData): Promise<AiActionState> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  if (!threadId || !(await hasValidKey(user.id))) return AI_ACTION_IDLE;
  if (await hasFreshPendingDraft(getDb(), user.id, threadId, new Date())) return AI_ACTION_IDLE;
  // A confirmed send of this thread is running: no regenerate until it ends (spec M6 §2.1).
  if (await hasActiveSend(getDb(), user.id, threadId)) return AI_ACTION_IDLE;
  if (await overAiLimit(user.id, "draft")) return { error: "ai_rate_limited" };
  const prefs = await getWritingPreferences(getDb(), user.id);
  const toneValue = field(formData, "tone");
  const tone: ReplyTone = (REPLY_TONES as readonly string[]).includes(toneValue)
    ? (toneValue as ReplyTone)
    : prefs.defaultTone;
  const instructions = field(formData, "instructions").trim().slice(0, MAX_INSTRUCTIONS) || null;
  let draftId: string;
  try {
    draftId = await createPendingDraft(getDb(), {
      threadId,
      userId: user.id,
      tone,
      instructions,
      // The message being answered: pinned now so newer mail does not change the reply target.
      forMessageId: await latestInboundMessageId(getDb(), user.id, threadId),
      // Placeholder, never decrypted: completeDraft replaces it (AAD is per draft id, unknown before insert).
      placeholderCiphertext: await getEncryptor().encrypt("", aad.replyDraft("pending")),
      aiProvider: "anthropic",
      model: prefs.generationModel || DEFAULT_AI_MODELS.generation,
    });
  } catch (error) {
    // Ownership was checked above, so this is unreachable in practice.
    if (error instanceof Error && error.message === "thread_not_owned") return AI_ACTION_IDLE;
    throw error;
  }
  try {
    await getQueue().enqueue("draft.generate", { draftId }, { jobId: `draft_${draftId}` });
  } catch (error) {
    getLogger().warn({ threadId, draftId, error: errorFields(error) }, "draft not enqueued");
    await failDraft(getDb(), draftId, "queue_unavailable");
    revalidatePath(`/thread/${threadId}`);
    return { error: "queue_unavailable" };
  }
  revalidatePath(`/thread/${threadId}`);
  return AI_ACTION_IDLE;
}

export async function saveDraftEditAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  const draftId = field(formData, "draftId");
  if (!threadId || !UUID.test(draftId)) return;
  const draft = await getDraftForUser(getDb(), user.id, draftId);
  if (!draft || draft.threadId !== threadId) return;
  const body = normalizeBody(field(formData, "body"));
  if (!body.trim()) return;
  await updateDraftBody(
    getDb(),
    user.id,
    draftId,
    await getEncryptor().encrypt(body, aad.replyDraft(draftId)),
  );
  revalidatePath(`/thread/${threadId}`);
}

export async function saveDraftToGmailAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  const draftId = field(formData, "draftId");
  if (!threadId || !UUID.test(draftId)) return;
  const draft = await getDraftForUser(getDb(), user.id, draftId);
  if (!draft || draft.threadId !== threadId) return;
  if (draft.status !== "generated" && draft.status !== "edited" && draft.status !== "saved") return;
  const body = normalizeBody(field(formData, "body"));
  // Persist unsaved edits first so Gmail gets exactly what the user sees; an untouched body is
  // not rewritten, so a generated draft stays "generated".
  if (body.trim()) {
    const enc = getEncryptor();
    let current: string;
    try {
      current = await enc.decryptString(draft.bodyCiphertext, aad.replyDraft(draft.id));
    } catch {
      // Unreadable stored body: do not save something we cannot compare or trust.
      return;
    }
    if (current !== body) {
      await updateDraftBody(
        getDb(),
        user.id,
        draftId,
        await enc.encrypt(body, aad.replyDraft(draftId)),
      );
    }
  }
  const now = new Date();
  if (await requestDraftSave(getDb(), user.id, draftId, now)) {
    try {
      await getQueue().enqueue(
        "draft.save",
        { draftId },
        { jobId: `save_${draftId}_${now.getTime()}` },
      );
    } catch (error) {
      getLogger().warn({ threadId, draftId, error: errorFields(error) }, "draft save not enqueued");
      await failDraftSave(getDb(), draftId, "queue_unavailable");
    }
  }
  revalidatePath(`/thread/${threadId}`);
}

export async function discardDraftAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const threadId = await ownedThread(user.id, formData);
  const draftId = field(formData, "draftId");
  if (!threadId || !UUID.test(draftId)) return;
  const draft = await getDraftForUser(getDb(), user.id, draftId);
  if (!draft || draft.threadId !== threadId) return;
  await discardDraft(getDb(), user.id, draftId);
  revalidatePath(`/thread/${threadId}`);
}
