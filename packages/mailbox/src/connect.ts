import { randomUUID } from "node:crypto";
import type { MailProviderId } from "@replywise/core";
import { aad } from "@replywise/crypto";
import {
  consumeOAuthState,
  deleteOAuthState,
  insertAuditLog,
  insertOAuthState,
  mailAccounts,
} from "@replywise/db";
import {
  codeChallengeS256,
  hashState,
  type MailOAuthProvider,
  missingScopes,
  randomToken,
  type TokenGrant,
} from "@replywise/mail";
import { and, eq } from "drizzle-orm";
import { clock, type MailboxDeps, type RequestContext } from "./deps";
import { ConnectError, type ConnectFailure } from "./errors";
import { encryptTokens } from "./tokens-codec";

export const MAILBOXES_PATH = "/settings/mailboxes";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function providerFor(deps: MailboxDeps, id: MailProviderId): MailOAuthProvider {
  const provider = deps.providers[id];
  if (!provider) throw new ConnectError("not_configured");
  return provider;
}

/** Revokes a grant this flow obtained but cannot use. Best effort: returns the error class. */
async function revokeFreshGrant(
  provider: MailOAuthProvider,
  grant: TokenGrant,
): Promise<string | null> {
  try {
    await provider.revoke(grant.tokens);
    return null;
  } catch (error) {
    return error instanceof Error ? error.name : "unknown";
  }
}

function failedAfterGrant(
  reason: ConnectFailure,
  revokeError: string | null,
  detail?: string,
): ConnectError {
  const failure = new ConnectError(reason, detail);
  failure.revokeError = revokeError;
  return failure;
}

const MAILBOX_UNIQUE_INDEX = "mail_accounts_user_provider_email_uq";

/**
 * A 23505 on the mailbox unique index only (a concurrent first connect won the insert). postgres.js
 * sets code and constraint_name on its error; Drizzle wraps it as `cause`. Any other unique
 * violation is an ordinary failure and revokes.
 */
export function isMailboxUniqueViolation(error: unknown): boolean {
  const matches = (value: unknown) => {
    if (!value || typeof value !== "object") return false;
    const { code, constraint_name } = value as { code?: unknown; constraint_name?: unknown };
    return code === "23505" && constraint_name === MAILBOX_UNIQUE_INDEX;
  };
  return matches(error) || (error instanceof Error && matches(error.cause));
}

/**
 * The provider ended the flow with an error (e.g. access_denied): consume the state now instead
 * of waiting for the hourly purge (spec M7a §3.3). Only the user's own state is deleted.
 */
export async function abandonConnect(
  deps: Pick<MailboxDeps, "db">,
  input: { userId: string; state: string },
): Promise<void> {
  await deleteOAuthState(deps.db, hashState(input.state), input.userId);
}

/** Creates a single-use state and returns the provider's authorization URL. */
export async function startConnect(
  deps: MailboxDeps,
  input: { userId: string; provider: MailProviderId; redirectUri: string; loginHint?: string },
): Promise<string> {
  const provider = providerFor(deps, input.provider);
  const state = randomToken();
  const codeVerifier = randomToken(48);
  const stateHash = hashState(state);

  await insertOAuthState(deps.db, {
    stateHash,
    userId: input.userId,
    provider: input.provider,
    codeVerifierCiphertext: await deps.encryptor.encrypt(
      codeVerifier,
      aad.oauthVerifier(stateHash),
    ),
    returnTo: MAILBOXES_PATH,
    expiresAt: new Date(clock(deps).getTime() + OAUTH_STATE_TTL_MS),
  });

  return provider.buildAuthorizationUrl({
    state,
    codeChallenge: codeChallengeS256(codeVerifier),
    redirectUri: input.redirectUri,
    ...(input.loginHint ? { loginHint: input.loginHint } : {}),
  });
}

export interface CompleteConnectInput {
  userId: string;
  provider: MailProviderId;
  code: string;
  state: string;
  redirectUri: string;
  context?: RequestContext;
}

export async function completeConnect(
  deps: MailboxDeps,
  input: CompleteConnectInput,
): Promise<{ mailAccountId: string; emailAddress: string; reconnected: boolean }> {
  const provider = providerFor(deps, input.provider);
  const now = clock(deps);
  const stateHash = hashState(input.state);

  const stored = await consumeOAuthState(deps.db, stateHash);
  if (!stored || stored.userId !== input.userId) throw new ConnectError("invalid_state");
  if (stored.provider !== input.provider) throw new ConnectError("provider_mismatch");
  if (stored.expiresAt.getTime() <= now.getTime()) throw new ConnectError("expired_state");

  const codeVerifier = await deps.encryptor.decryptString(
    stored.codeVerifierCiphertext,
    aad.oauthVerifier(stateHash),
  );

  let grant: TokenGrant;
  try {
    grant = await provider.exchangeCode(
      { code: input.code, codeVerifier, redirectUri: input.redirectUri },
      now,
    );
  } catch (error) {
    throw new ConnectError("provider_error", error instanceof Error ? error.name : undefined);
  }

  const missing = missingScopes(grant.grantedScopes, provider.requiredScopes);
  if (missing.length > 0) {
    throw failedAfterGrant(
      "missing_scopes",
      await revokeFreshGrant(provider, grant),
      missing.join(" "),
    );
  }

  let profile: Awaited<ReturnType<MailOAuthProvider["getProfile"]>>;
  try {
    profile = await provider.getProfile(grant.tokens.accessToken);
  } catch (error) {
    throw failedAfterGrant(
      "provider_error",
      await revokeFreshGrant(provider, grant),
      error instanceof Error ? error.name : undefined,
    );
  }

  try {
    return await storeMailbox(deps, input, grant, profile);
  } catch (error) {
    if (isMailboxUniqueViolation(error)) {
      // A concurrent first connect of this mailbox won the insert. Google revocation is per
      // user+client, so revoking this grant would also revoke the winner's tokens: keep it.
      throw new ConnectError("already_connected");
    }
    throw failedAfterGrant(
      "provider_error",
      await revokeFreshGrant(provider, grant),
      error instanceof Error ? error.name : undefined,
    );
  }
}

/** Inserts or reconnects the mailbox row and audits it, in one transaction. */
async function storeMailbox(
  deps: MailboxDeps,
  input: CompleteConnectInput,
  grant: TokenGrant,
  profile: Awaited<ReturnType<MailOAuthProvider["getProfile"]>>,
): Promise<{ mailAccountId: string; emailAddress: string; reconnected: boolean }> {
  return deps.db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: mailAccounts.id })
      .from(mailAccounts)
      .where(
        and(
          eq(mailAccounts.userId, input.userId),
          eq(mailAccounts.provider, input.provider),
          eq(mailAccounts.emailAddress, profile.email),
        ),
      )
      .for("update");

    const mailAccountId = existing?.id ?? randomUUID();
    const tokensCiphertext = await encryptTokens(deps.encryptor, mailAccountId, grant.tokens);

    if (existing) {
      await tx
        .update(mailAccounts)
        .set({
          tokensCiphertext,
          grantedScopes: grant.grantedScopes,
          displayName: profile.displayName,
          status: "active",
          lastError: null,
        })
        .where(eq(mailAccounts.id, mailAccountId));
    } else {
      await tx.insert(mailAccounts).values({
        id: mailAccountId,
        userId: input.userId,
        provider: input.provider,
        emailAddress: profile.email,
        displayName: profile.displayName,
        grantedScopes: grant.grantedScopes,
        tokensCiphertext,
      });
    }

    await insertAuditLog(tx, {
      userId: input.userId,
      action: existing ? "mailbox.reconnected" : "mailbox.connected",
      targetType: "mail_account",
      targetId: mailAccountId,
      ip: input.context?.ip ?? null,
      userAgent: input.context?.userAgent ?? null,
      metadata: { provider: input.provider },
    });

    return { mailAccountId, emailAddress: profile.email, reconnected: Boolean(existing) };
  });
}
