import { Notice } from "@/components/patterns/notice";
import { AI_RATE_LIMITED_MESSAGE, type AiActionState } from "@/lib/draft-messages";

/** Explains the hourly AI limit when a Summarize or Generate action refused (spec M7a §2). */
export function AiLimitAlert({ error }: { error: AiActionState["error"] }) {
  if (error !== "ai_rate_limited") return null;
  return <Notice tone="danger">{AI_RATE_LIMITED_MESSAGE}</Notice>;
}
