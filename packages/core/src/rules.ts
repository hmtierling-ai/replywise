import type { InsightScores } from "./categories";
import type { EmailAddress } from "./mail";

/**
 * How the inbox is sorted (spec M8 §3.3, Task 13): AI classification with the user's key (the
 * default, also for users without a preferences row), free rules, or off (no automatic sorting).
 */
export const PRIORITIZATIONS = ["ai", "rules", "off"] as const;
export type Prioritization = (typeof PRIORITIZATIONS)[number];
export const DEFAULT_PRIORITIZATION: Prioritization = "ai";

export function isPrioritization(value: string): value is Prioritization {
  return (PRIORITIZATIONS as readonly string[]).includes(value);
}

/** Who wrote a thread_insights row. */
export const INSIGHT_SOURCES = ["rules", "ai"] as const;
export type InsightSource = (typeof INSIGHT_SOURCES)[number];

/** Stored in thread_insights.model and prompt_version for rule rows. */
export const RULES_MODEL = "rules";
export const RULES_VERSION = "rules-v1";

export interface RulesInput {
  /** The mailbox owner's address (the mailbox email). */
  mailboxEmail: string;
  /** Gmail labels of the thread. */
  labels: readonly string[];
  /** Newest message of the thread. Rules only run when it is inbound. */
  from: EmailAddress;
  to: readonly EmailAddress[];
  cc: readonly EmailAddress[];
  subject: string;
  /** The user has sent mail to this sender before, in this mailbox. */
  knownCorrespondent: boolean;
  /** The newest inbound message carries bulk-mail headers (unsubscribe link, list id, ...). */
  newestInboundIsBulk: boolean;
}

export interface RulesResult extends InsightScores {
  reasons: string[];
}

/** Fixed, human-readable reasons. Only the sender's name comes from synced data. */
export const RULE_REASONS = {
  urgentTerm: "The subject mentions urgency or a deadline",
  direct: "Sent directly to you",
  gmailImportant: "Gmail marked it as important",
  starred: "You starred it",
  person: "From a person, not an automated sender",
  ccOnly: "You are only in copy",
  automated: "Automated sender",
  bulk: "Bulk email (has an unsubscribe link)",
  notDirect: "Not addressed to you directly",
} as const;

export function knownCorrespondentReason(sender: string): string {
  return `You have written to ${sender} before`;
}

const URGENCY_TERMS = new Set(["urgente", "urgent", "asap", "hoje", "today", "prazo", "deadline"]);

/** Automated local parts, matched as a whole local part or a segment split by . + _ or -. */
const AUTOMATED_LOCAL_PART =
  /(?:^|[.+_-])(?:noreply|no-reply|donotreply|do-not-reply|notifications?|mailer-daemon|bounce|newsletter|alerts?)(?=$|[.+_-])/i;

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Whole-word, case- and accent-insensitive match against the urgency terms (spec M8 §3.1). */
export function hasUrgencyTerm(subject: string): boolean {
  return fold(subject)
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => URGENCY_TERMS.has(word));
}

export function isAutomatedSender(address: string): boolean {
  const at = address.lastIndexOf("@");
  return AUTOMATED_LOCAL_PART.test(at >= 0 ? address.slice(0, at) : address);
}

/**
 * Rule-based priority (spec M8 §3.1), first match wins. The scores are chosen so that
 * `deriveCategory(scores)` is the rule's category: urgent (4, 4), important (2, 4),
 * needs_reply (2, 3, true), informational (1, 2), low_priority (1, 1).
 */
export function prioritizeByRules(input: RulesInput): RulesResult {
  const me = input.mailboxEmail.trim().toLowerCase();
  const addressed = (list: readonly EmailAddress[]) =>
    list.some((a) => a.address.trim().toLowerCase() === me);
  const inTo = addressed(input.to);
  const inCc = addressed(input.cc);
  const automatedAddress = isAutomatedSender(input.from.address);
  const bulk = input.newestInboundIsBulk;
  const automated = automatedAddress || bulk;
  const known = input.knownCorrespondent;
  const sender = (input.from.name?.trim() || input.from.address).slice(0, 80);
  // Rules only score a thread whose newest message is inbound, so that part of the Needs Reply
  // condition always holds here.
  const needsReply = inTo && !automated;

  if (hasUrgencyTerm(input.subject) && (inTo || known)) {
    return {
      urgency: 4,
      importance: 4,
      needsReply,
      reasons: [
        RULE_REASONS.urgentTerm,
        ...(inTo ? [RULE_REASONS.direct] : []),
        ...(known ? [knownCorrespondentReason(sender)] : []),
      ],
    };
  }

  const gmailImportant = input.labels.includes("IMPORTANT");
  const starred = input.labels.includes("STARRED");
  if (gmailImportant || starred || (known && inTo)) {
    return {
      urgency: 2,
      importance: 4,
      needsReply,
      reasons: [
        ...(gmailImportant ? [RULE_REASONS.gmailImportant] : []),
        ...(starred ? [RULE_REASONS.starred] : []),
        ...(known && inTo ? [knownCorrespondentReason(sender)] : []),
      ],
    };
  }

  if (needsReply) {
    return {
      urgency: 2,
      importance: 3,
      needsReply: true,
      reasons: [RULE_REASONS.direct, RULE_REASONS.person],
    };
  }

  const ccOnly = inCc && !inTo;
  if (ccOnly || automated) {
    return {
      urgency: 1,
      importance: 2,
      needsReply: false,
      reasons: [
        ...(ccOnly ? [RULE_REASONS.ccOnly] : []),
        ...(automatedAddress ? [RULE_REASONS.automated] : []),
        ...(bulk ? [RULE_REASONS.bulk] : []),
      ],
    };
  }

  return { urgency: 1, importance: 1, needsReply: false, reasons: [RULE_REASONS.notDirect] };
}
