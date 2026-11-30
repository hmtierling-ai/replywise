export type ConnectFailure =
  | "not_configured"
  | "invalid_state"
  | "expired_state"
  | "provider_mismatch"
  | "access_denied"
  | "missing_scopes"
  | "already_connected"
  | "provider_error";

export class ConnectError extends Error {
  /** Error class of a failed best-effort revoke of the fresh grant, for logging only. */
  revokeError: string | null = null;

  constructor(
    readonly reason: ConnectFailure,
    detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "ConnectError";
  }
}

export class ReauthRequiredError extends Error {
  constructor(readonly mailAccountId: string) {
    super(`Mailbox ${mailAccountId} must be reconnected`);
    this.name = "ReauthRequiredError";
  }
}

export class MailAccountNotFoundError extends Error {
  constructor(readonly mailAccountId: string) {
    super(`Mailbox ${mailAccountId} not found`);
    this.name = "MailAccountNotFoundError";
  }
}

/**
 * A mailbox without usable tokens outside the connect flow (spec M7a §4): its provider is no
 * longer configured on this server, or its stored tokens cannot be decrypted or parsed.
 */
export class MailboxNotReadyError extends Error {
  constructor(
    readonly mailAccountId: string,
    readonly reason: "provider_not_configured" | "tokens_unreadable",
  ) {
    super(`Mailbox ${mailAccountId} has no usable tokens (${reason})`);
    this.name = "MailboxNotReadyError";
  }
}
