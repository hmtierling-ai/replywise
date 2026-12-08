export const MAIL_PROVIDERS = ["gmail", "outlook"] as const;
export type MailProviderId = (typeof MAIL_PROVIDERS)[number];

export function isMailProviderId(value: string): value is MailProviderId {
  return (MAIL_PROVIDERS as readonly string[]).includes(value);
}

export interface EmailAddress {
  name: string | null;
  address: string;
}

/**
 * The message a reply answers (messages oldest first): the pinned one if it is not the user's
 * own, else the newest message from someone else. Shared by the worker and the send dialog.
 */
export function pickReplyTarget<M extends { id: string; isFromUser: boolean }>(
  messages: readonly M[],
  forMessageId: string | null,
): M | null {
  const pinned = forMessageId
    ? messages.find((m) => m.id === forMessageId && !m.isFromUser)
    : undefined;
  return pinned ?? messages.findLast((m) => !m.isFromUser) ?? null;
}

/** "Re: <subject>" unless it already starts with Re:, on one line. */
export function replySubject(subject: string): string {
  const s = subject.replace(/[\r\n]+/g, " ").trim();
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

/** Gmail scope that allows moving threads to and from Trash (spec M8 §2.1). */
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

/** Most threads one trash or untrash request may move (spec M8 §2.3). */
export const TRASH_MAX_THREADS = 50;

/**
 * Trash works for Gmail mailboxes whose stored grant includes gmail.modify. Mailboxes connected
 * before M8 lack it and stay active; they need one reconnect (spec M8 §2.1).
 */
export function canTrashMailbox(mailbox: {
  provider: MailProviderId;
  grantedScopes: readonly string[];
}): boolean {
  return mailbox.provider === "gmail" && mailbox.grantedScopes.includes(GMAIL_MODIFY_SCOPE);
}
