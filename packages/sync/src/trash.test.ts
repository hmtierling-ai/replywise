import { ProviderHttpError } from "@replywise/mail";
import { MailboxNotReadyError, ReauthRequiredError } from "@replywise/mailbox";
import { describe, expect, it } from "vitest";
import { trashFailureCode } from "./trash";

const path = "/gmail/v1/users/me/threads/g1/trash";

describe("trashFailureCode", () => {
  it("maps errors to the fixed trash codes", () => {
    expect(trashFailureCode(new ProviderHttpError(429, path, true))).toBe("rate_limited");
    // Gmail reports quota errors as 403 with a rate-limit reason: still rate_limited.
    expect(trashFailureCode(new ProviderHttpError(403, path, true))).toBe("rate_limited");
    expect(trashFailureCode(new ProviderHttpError(401, path))).toBe("needs_reauth");
    expect(trashFailureCode(new ProviderHttpError(403, path))).toBe("needs_reauth");
    expect(trashFailureCode(new ReauthRequiredError("m1"))).toBe("needs_reauth");
    expect(trashFailureCode(new MailboxNotReadyError("m1", "tokens_unreadable"))).toBe(
      "needs_reauth",
    );
    expect(trashFailureCode(new ProviderHttpError(500, path))).toBe("gmail_error");
    expect(trashFailureCode(new Error("boom"))).toBe("gmail_error");
  });
});
