import type { MailProviderId } from "@replywise/core";
import { insertAuditLog, mailAccounts } from "@replywise/db";
import { OAuthError } from "@replywise/mail";
import { eq } from "drizzle-orm";
import { clock, type MailboxDeps } from "./deps";
import { MailAccountNotFoundError, MailboxNotReadyError, ReauthRequiredError } from "./errors";
import { decryptTokens, encryptTokens } from "./tokens-codec";

export const REFRESH_SKEW_MS = 5 * 60 * 1000;
const REAUTH_MESSAGE = "Access was revoked or expired. Reconnect this mailbox.";

type Outcome = { accessToken: string; provider: MailProviderId } | { reauth: true };

export interface AccessTokenOptions {
  /** Refresh unless the token stays valid at least this long (default REFRESH_SKEW_MS). */
  minValidityMs?: number;
}

function isFresh(expiresAt: string, now: Date, minValidityMs: number): boolean {
  return new Date(expiresAt).getTime() - minValidityMs > now.getTime();
}

async function readTokens(deps: MailboxDeps, mailAccountId: string, blob: Buffer) {
  try {
    return await decryptTokens(deps.encryptor, mailAccountId, blob);
  } catch {
    throw new MailboxNotReadyError(mailAccountId, "tokens_unreadable");
  }
}

/**
 * Returns a usable access token, refreshing it when it expires within 5 minutes (or within
 * `options.minValidityMs`, for long-running callers such as sync).
 * Fresh tokens are read without locking. Refreshes run under a row lock (SELECT … FOR UPDATE)
 * and re-check freshness after acquiring it, so concurrent callers never refresh twice —
 * important for Microsoft, which rotates refresh tokens. A successful refresh never changes
 * the mailbox status or last error (sync owns those).
 *
 * NOT user-scoped: call only from trusted server code with an id from a trusted source, and
 * never from inside an open transaction that touches the same mailbox row.
 */
export async function getValidAccessToken(
  deps: MailboxDeps,
  mailAccountId: string,
  options: AccessTokenOptions = {},
): Promise<{ accessToken: string; provider: MailProviderId }> {
  const minValidityMs = options.minValidityMs ?? REFRESH_SKEW_MS;
  const [current] = await deps.db
    .select({
      id: mailAccounts.id,
      status: mailAccounts.status,
      provider: mailAccounts.provider,
      tokensCiphertext: mailAccounts.tokensCiphertext,
    })
    .from(mailAccounts)
    .where(eq(mailAccounts.id, mailAccountId));
  if (!current) throw new MailAccountNotFoundError(mailAccountId);
  if (current.status === "needs_reauth") throw new ReauthRequiredError(mailAccountId);
  const stored = await readTokens(deps, current.id, current.tokensCiphertext);
  if (isFresh(stored.expiresAt, clock(deps), minValidityMs)) {
    return { accessToken: stored.accessToken, provider: current.provider };
  }

  const outcome = await deps.db.transaction(async (tx): Promise<Outcome> => {
    const [account] = await tx
      .select()
      .from(mailAccounts)
      .where(eq(mailAccounts.id, mailAccountId))
      .for("update");
    if (!account) throw new MailAccountNotFoundError(mailAccountId);
    if (account.status === "needs_reauth") return { reauth: true };

    const now = clock(deps);
    const tokens = await readTokens(deps, account.id, account.tokensCiphertext);
    if (isFresh(tokens.expiresAt, now, minValidityMs)) {
      return { accessToken: tokens.accessToken, provider: account.provider };
    }

    const provider = deps.providers[account.provider];
    if (!provider) throw new MailboxNotReadyError(account.id, "provider_not_configured");

    try {
      const grant = await provider.refresh(tokens, now);
      await tx
        .update(mailAccounts)
        .set({
          tokensCiphertext: await encryptTokens(deps.encryptor, account.id, grant.tokens),
          grantedScopes:
            grant.grantedScopes.length > 0 ? grant.grantedScopes : account.grantedScopes,
        })
        .where(eq(mailAccounts.id, account.id));
      return { accessToken: grant.tokens.accessToken, provider: account.provider };
    } catch (error) {
      if (!(error instanceof OAuthError) || error.code !== "invalid_grant") throw error;
      // Persist the state change, then report it after the transaction commits.
      await tx
        .update(mailAccounts)
        .set({ status: "needs_reauth", lastError: REAUTH_MESSAGE })
        .where(eq(mailAccounts.id, account.id));
      await insertAuditLog(tx, {
        userId: account.userId,
        action: "mailbox.reauth_required",
        targetType: "mail_account",
        targetId: account.id,
        metadata: { provider: account.provider },
      });
      return { reauth: true };
    }
  });

  if ("reauth" in outcome) throw new ReauthRequiredError(mailAccountId);
  return outcome;
}
