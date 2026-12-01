import { aad } from "@replywise/crypto";
import { auditLogs, type Db, mailAccounts, mailOAuthStates } from "@replywise/db";
import { insertUser, resetTestDb, setupTestDb } from "@replywise/db/testing";
import { codeChallengeS256 } from "@replywise/mail";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { abandonConnect, completeConnect, MAILBOXES_PATH, startConnect } from "./connect";
import type { MailboxDeps } from "./deps";
import { ConnectError } from "./errors";
import { createFakeProvider, testEncryptor } from "./testing";
import { decryptTokens } from "./tokens-codec";

const REDIRECT = "http://localhost:3000/api/oauth/gmail/callback";
const T0 = new Date("2026-11-16T12:00:00Z");

let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await setupTestDb());
  // Leftover from an aborted run would make every connect fail.
  await db.execute(sql`alter table mail_accounts drop constraint if exists m7a_fail`);
  await db.execute(sql`drop index if exists m7a_one_per_user`);
});
afterAll(async () => close());
beforeEach(async () => resetTestDb(db));

function deps(fake = createFakeProvider("gmail"), now = T0): MailboxDeps {
  return { db, encryptor: testEncryptor(), providers: { gmail: fake.provider }, now: () => now };
}

async function begin(d: MailboxDeps, userId: string) {
  const url = await startConnect(d, { userId, provider: "gmail", redirectUri: REDIRECT });
  const state = new URL(url).searchParams.get("state");
  if (!state) throw new Error("no state in authorization URL");
  return state;
}

const reason = (r: ConnectError["reason"]) => (e: unknown) =>
  e instanceof ConnectError && e.reason === r;

describe("startConnect", () => {
  it("stores only a hash of the state and an encrypted PKCE verifier", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail");
    const d = deps(fake);
    const state = await begin(d, user.id);

    const [row] = await db.select().from(mailOAuthStates);
    expect(row?.stateHash).not.toBe(state);
    expect(row?.stateHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.returnTo).toBe(MAILBOXES_PATH);
    expect(row?.expiresAt.getTime()).toBe(T0.getTime() + 10 * 60_000);
    if (!row) throw new Error("no state row");
    const verifier = await d.encryptor.decryptString(
      row.codeVerifierCiphertext,
      aad.oauthVerifier(row.stateHash),
    );
    expect(codeChallengeS256(verifier)).toBe(fake.calls.lastAuthorization?.codeChallenge);
    expect(row.codeVerifierCiphertext.includes(Buffer.from(verifier))).toBe(false);
  });

  it("refuses providers that are not configured", async () => {
    const user = await insertUser(db);
    const d: MailboxDeps = { ...deps(), providers: {} };
    await expect(
      startConnect(d, { userId: user.id, provider: "gmail", redirectUri: REDIRECT }),
    ).rejects.toSatisfy(reason("not_configured"));
  });
});

describe("completeConnect", () => {
  it("connects a mailbox with encrypted tokens, PKCE verified, and audits it", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { email: "me@gmail.com" });
    const d = deps(fake);
    const state = await begin(d, user.id);

    const result = await completeConnect(d, {
      userId: user.id,
      provider: "gmail",
      code: "good-code",
      state,
      redirectUri: REDIRECT,
      context: { ip: "203.0.113.9", userAgent: "vitest" },
    });

    expect(result).toMatchObject({ emailAddress: "me@gmail.com", reconnected: false });
    expect(codeChallengeS256(fake.calls.lastCodeVerifier)).toBe(
      fake.calls.lastAuthorization?.codeChallenge,
    );
    const [account] = await db.select().from(mailAccounts);
    if (!account) throw new Error("no account");
    expect(account.id).toBe(result.mailAccountId);
    expect(account.status).toBe("active");
    expect(account.grantedScopes).toEqual(["scope.read", "scope.compose"]);
    expect(account.tokensCiphertext.includes(Buffer.from("access-1"))).toBe(false);
    const tokens = await decryptTokens(d.encryptor, result.mailAccountId, account.tokensCiphertext);
    expect(tokens.accessToken).toBe("access-1");

    const [audit] = await db.select().from(auditLogs);
    expect(audit).toMatchObject({
      action: "mailbox.connected",
      targetId: result.mailAccountId,
      ip: "203.0.113.9",
      metadata: { provider: "gmail" },
    });
    expect(await db.select().from(mailOAuthStates)).toHaveLength(0);
  });

  it("rejects a state that was already used", async () => {
    const user = await insertUser(db);
    const d = deps();
    const state = await begin(d, user.id);
    const input = {
      userId: user.id,
      provider: "gmail" as const,
      code: "c",
      state,
      redirectUri: REDIRECT,
    };
    await completeConnect(d, input);
    await expect(completeConnect(d, input)).rejects.toSatisfy(reason("invalid_state"));
  });

  it("rejects a state issued to a different user", async () => {
    const alice = await insertUser(db);
    const mallory = await insertUser(db);
    const d = deps();
    const state = await begin(d, alice.id);
    await expect(
      completeConnect(d, {
        userId: mallory.id,
        provider: "gmail",
        code: "c",
        state,
        redirectUri: REDIRECT,
      }),
    ).rejects.toSatisfy(reason("invalid_state"));
    expect(await db.select().from(mailAccounts)).toHaveLength(0);
  });

  it("rejects an expired state", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail");
    const state = await begin(deps(fake, T0), user.id);
    const later = deps(fake, new Date(T0.getTime() + 11 * 60_000));
    await expect(
      completeConnect(later, {
        userId: user.id,
        provider: "gmail",
        code: "c",
        state,
        redirectUri: REDIRECT,
      }),
    ).rejects.toSatisfy(reason("expired_state"));
  });

  it("rejects a state replayed against another provider", async () => {
    const user = await insertUser(db);
    const gmail = createFakeProvider("gmail");
    const outlook = createFakeProvider("outlook");
    const d: MailboxDeps = {
      ...deps(gmail),
      providers: { gmail: gmail.provider, outlook: outlook.provider },
    };
    const state = await begin(d, user.id);
    await expect(
      completeConnect(d, {
        userId: user.id,
        provider: "outlook",
        code: "c",
        state,
        redirectUri: REDIRECT,
      }),
    ).rejects.toSatisfy(reason("provider_mismatch"));
  });

  it("refuses the connection when required scopes were not granted", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { grantedScopes: ["scope.read"] });
    const d = deps(fake);
    const state = await begin(d, user.id);
    await expect(
      completeConnect(d, {
        userId: user.id,
        provider: "gmail",
        code: "c",
        state,
        redirectUri: REDIRECT,
      }),
    ).rejects.toSatisfy(reason("missing_scopes"));
    expect(await db.select().from(mailAccounts)).toHaveLength(0);
    expect(fake.calls.revoke).toBe(1);
  });

  it("maps a failed code exchange to provider_error", async () => {
    const user = await insertUser(db);
    const d = deps();
    const state = await begin(d, user.id);
    await expect(
      completeConnect(d, {
        userId: user.id,
        provider: "gmail",
        code: "bad-code",
        state,
        redirectUri: REDIRECT,
      }),
    ).rejects.toSatisfy(reason("provider_error"));
  });

  it("reconnecting the same mailbox keeps its id and restores active status", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { email: "me@gmail.com" });
    const d = deps(fake);
    const first = await completeConnect(d, {
      userId: user.id,
      provider: "gmail",
      code: "c",
      state: await begin(d, user.id),
      redirectUri: REDIRECT,
    });
    await db
      .update(mailAccounts)
      .set({ status: "needs_reauth", lastError: "revoked" })
      .where(eq(mailAccounts.id, first.mailAccountId));

    const second = await completeConnect(d, {
      userId: user.id,
      provider: "gmail",
      code: "c",
      state: await begin(d, user.id),
      redirectUri: REDIRECT,
    });
    expect(second).toMatchObject({ mailAccountId: first.mailAccountId, reconnected: true });
    const [account] = await db.select().from(mailAccounts);
    if (!account) throw new Error("no account");
    expect(account).toMatchObject({ status: "active", lastError: null });
    const tokens = await decryptTokens(d.encryptor, first.mailAccountId, account.tokensCiphertext);
    expect(tokens.accessToken).toBe("access-2");
    const actions = (await db.select().from(auditLogs)).map((a) => a.action).sort();
    expect(actions).toEqual(["mailbox.connected", "mailbox.reconnected"]);
  });
});

describe("completeConnect failure paths (spec M7a §3.3)", () => {
  const input = (userId: string, state: string) => ({
    userId,
    provider: "gmail" as const,
    code: "c",
    state,
    redirectUri: REDIRECT,
  });

  it("revokes the fresh grant when the profile cannot be read", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { profileError: true });
    const d = deps(fake);
    await expect(completeConnect(d, input(user.id, await begin(d, user.id)))).rejects.toSatisfy(
      reason("provider_error"),
    );
    expect(fake.calls.revoke).toBe(1);
    expect(await db.select().from(mailAccounts)).toHaveLength(0);
  });

  it("reports a failed revoke by error class only", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail", { profileError: true, revokeError: true });
    const d = deps(fake);
    const error = await completeConnect(d, input(user.id, await begin(d, user.id))).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConnectError);
    expect((error as ConnectError).revokeError).toBe("Error");
  });

  it("revokes the fresh grant when the mailbox cannot be stored", async () => {
    const user = await insertUser(db);
    const fake = createFakeProvider("gmail");
    const d = deps(fake);
    const state = await begin(d, user.id);
    await db.execute(
      sql`alter table mail_accounts add constraint m7a_fail check (false) not valid`,
    );
    try {
      await expect(completeConnect(d, input(user.id, state))).rejects.toSatisfy(
        reason("provider_error"),
      );
    } finally {
      await db.execute(sql`alter table mail_accounts drop constraint if exists m7a_fail`);
    }
    expect(fake.calls.revoke).toBe(1);
  });

  it("revokes on a unique violation of any other constraint", async () => {
    const user = await insertUser(db);
    const first = deps(createFakeProvider("gmail", { email: "first@gmail.com" }));
    await completeConnect(first, input(user.id, await begin(first, user.id)));
    const fake = createFakeProvider("gmail", { email: "second@gmail.com" });
    const d = deps(fake);
    const state = await begin(d, user.id);
    // A second mailbox of the same user now violates m7a_one_per_user, not the mailbox index.
    await db.execute(sql`create unique index m7a_one_per_user on mail_accounts (user_id)`);
    try {
      await expect(completeConnect(d, input(user.id, state))).rejects.toSatisfy(
        reason("provider_error"),
      );
    } finally {
      await db.execute(sql`drop index if exists m7a_one_per_user`);
    }
    expect(fake.calls.revoke).toBe(1);
    expect(await db.select().from(mailAccounts)).toHaveLength(1);
  });

  it("answers already_connected to the loser of two concurrent first connects, without revoking", async () => {
    const user = await insertUser(db);
    let arrived = 0;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const fake = createFakeProvider("gmail", {
      email: "me@gmail.com",
      beforeProfile: async () => {
        arrived += 1;
        if (arrived === 2) open();
        await gate;
      },
    });
    const base = deps(fake);
    // Token encryption runs inside the transaction, after the existing-row lookup: hold both
    // there so neither commits before the other has looked (otherwise the second one finds the
    // first one's row and reconnects, and the race is down to timing).
    let armed = false;
    let inTransaction = 0;
    let bothLooked: () => void = () => undefined;
    const looked = new Promise<void>((resolve) => {
      bothLooked = resolve;
    });
    const d: MailboxDeps = {
      ...base,
      encryptor: {
        ...base.encryptor,
        async encrypt(plaintext, aadValue) {
          if (armed) {
            inTransaction += 1;
            if (inTransaction === 2) bothLooked();
            await looked;
          }
          return base.encryptor.encrypt(plaintext, aadValue);
        },
      },
    };
    const s1 = await begin(d, user.id);
    const s2 = await begin(d, user.id);
    armed = true;
    const results = await Promise.allSettled([
      completeConnect(d, input(user.id, s1)),
      completeConnect(d, input(user.id, s2)),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(reason("already_connected")(rejected[0]?.reason)).toBe(true);
    expect(await db.select().from(mailAccounts)).toHaveLength(1);
    expect(fake.calls.revoke).toBe(0);
  });
});

describe("abandonConnect", () => {
  it("consumes the user's state at once", async () => {
    const user = await insertUser(db);
    const d = deps();
    const state = await begin(d, user.id);
    await abandonConnect(d, { userId: user.id, state });
    expect(await db.select().from(mailOAuthStates)).toEqual([]);
  });
});
