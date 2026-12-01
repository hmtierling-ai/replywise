import { MailboxNotReadyError, ReauthRequiredError } from "@replywise/mailbox";
import { describe, expect, it } from "vitest";
import { errorCode } from "./generation-errors";

describe("errorCode", () => {
  it("maps a mailbox without usable tokens to gmail_reauth, like a revoked one", () => {
    expect(errorCode(new MailboxNotReadyError("m1", "tokens_unreadable"))).toBe("gmail_reauth");
    expect(errorCode(new MailboxNotReadyError("m1", "provider_not_configured"))).toBe(
      "gmail_reauth",
    );
    expect(errorCode(new ReauthRequiredError("m1"))).toBe("gmail_reauth");
  });
});
