"use client";

import { useActionState } from "react";
import { summarizeThreadAction } from "@/app/(app)/thread/[id]/actions";
import { AiLimitAlert } from "@/components/thread/ai-limit-alert";
import { Button } from "@/components/ui/button";
import { AI_ACTION_IDLE, type AiActionState } from "@/lib/draft-messages";

/** Summarize button; explains the hourly limit when the action refuses (spec M7a §2). */
export function SummarizeForm({ threadId, label }: { threadId: string; label: string }) {
  const [state, formAction, pending] = useActionState(
    (_previous: AiActionState, formData: FormData) => summarizeThreadAction(formData),
    AI_ACTION_IDLE,
  );
  return (
    <form action={formAction} className="flex flex-col items-start gap-2">
      <input type="hidden" name="threadId" value={threadId} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {label}
      </Button>
      <AiLimitAlert error={state.error} />
    </form>
  );
}
