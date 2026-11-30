"use client";

import { REPLY_TONE_META, REPLY_TONES, type ReplyTone } from "@replywise/core";
import { useActionState } from "react";
import { generateDraftAction } from "@/app/(app)/thread/[id]/actions";
import { AiLimitAlert } from "@/components/thread/ai-limit-alert";
import { Button } from "@/components/ui/button";
import { AI_ACTION_IDLE, type AiActionState } from "@/lib/draft-messages";

/** Tone, instructions and Generate; explains the hourly limit when the action refuses. */
export function GenerateForm({
  threadId,
  defaultTone,
  regenerate,
}: {
  threadId: string;
  defaultTone: ReplyTone;
  regenerate: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    (_previous: AiActionState, formData: FormData) => generateDraftAction(formData),
    AI_ACTION_IDLE,
  );
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="threadId" value={threadId} />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="reply-tone" className="text-sm text-muted-foreground">
          Tone
        </label>
        <select
          id="reply-tone"
          name="tone"
          defaultValue={defaultTone}
          className="h-8 rounded-lg border border-border bg-background px-2 text-sm"
        >
          {REPLY_TONES.map((tone) => (
            <option key={tone} value={tone}>
              {REPLY_TONE_META[tone].label}
            </option>
          ))}
        </select>
      </div>
      <label htmlFor="reply-instructions" className="sr-only">
        Instructions (optional)
      </label>
      <textarea
        id="reply-instructions"
        name="instructions"
        maxLength={2000}
        rows={2}
        placeholder="Instructions (optional), e.g. suggest Thursday afternoon"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {regenerate ? "Regenerate" : "Generate reply"}
        </Button>
      </div>
      <AiLimitAlert error={state.error} />
    </form>
  );
}
