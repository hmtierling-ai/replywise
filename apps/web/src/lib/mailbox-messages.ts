import { isMailProviderId, type MailProviderId } from "@replywise/core";

export const PROVIDER_LABEL: Record<MailProviderId, string> = {
  gmail: "Gmail",
  outlook: "Outlook",
};

const MANUAL_REVOKE_HINT: Record<MailProviderId, string> = {
  gmail: "To also remove Replywise's access, visit myaccount.google.com/permissions.",
  outlook:
    "To also remove Replywise's access, visit account.microsoft.com → Privacy → Apps and services.",
};

export type Flash = { tone: "success" | "error" | "info"; message: string };

const ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "This provider isn't set up yet. Add its OAuth client ID and secret to the server configuration.",
  invalid_state: "That connection link was invalid or already used. Please try connecting again.",
  expired_state: "The connection took too long and expired. Please try again.",
  provider_mismatch:
    "The connection response didn't match the provider you chose. Please try again.",
  access_denied: "You declined access, so nothing was connected.",
  missing_scopes:
    "Replywise needs permission to read mail and create drafts. Please try again and allow all requested permissions.",
  provider_error: "The provider returned an error. Please try again in a moment.",
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function flashFromSearchParams(
  params: Record<string, string | string[] | undefined>,
): Flash | null {
  const error = first(params.error);
  if (error === "already_connected") {
    return {
      tone: "info",
      message:
        "This mailbox was already connected by another sign-in that finished first. It is ready to use.",
    };
  }
  if (error) {
    return {
      tone: "error",
      message: Object.hasOwn(ERROR_MESSAGES, error)
        ? (ERROR_MESSAGES[error] as string)
        : "Something went wrong while connecting. Please try again.",
    };
  }
  const connected = first(params.connected);
  if (connected && isMailProviderId(connected)) {
    return {
      tone: "success",
      message: `${PROVIDER_LABEL[connected]} connected. Replywise can now read your mail and save drafts — it never sends email without your confirmation.`,
    };
  }
  const disconnected = first(params.disconnected);
  if (disconnected && isMailProviderId(disconnected)) {
    if (first(params.manual) === "1") {
      return {
        tone: "info",
        message: `${PROVIDER_LABEL[disconnected]} disconnected and its data deleted. ${MANUAL_REVOKE_HINT[disconnected]}`,
      };
    }
    return {
      tone: "success",
      message: `${PROVIDER_LABEL[disconnected]} disconnected. Access was revoked and its data deleted.`,
    };
  }
  return null;
}

/** Visible reason for a disabled connect button (spec M7a §3.4). */
export function notConfiguredText(provider: MailProviderId): string {
  return `${PROVIDER_LABEL[provider]} isn't set up on this server yet (its OAuth client ID and secret are missing).`;
}

/** What happened to a needs_reauth mailbox and what to do about it (spec M7a §3.4). */
export function reauthExplanation(provider: MailProviderId, configured: boolean): string {
  const label = PROVIDER_LABEL[provider];
  const what = `${label} stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing.`;
  return configured
    ? `${what} Click Reconnect and sign in again to resume.`
    : `${what} Reconnecting needs ${label} to be set up on this server first.`;
}
