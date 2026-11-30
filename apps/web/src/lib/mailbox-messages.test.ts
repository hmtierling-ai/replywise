import { describe, expect, it } from "vitest";
import { flashFromSearchParams, notConfiguredText, reauthExplanation } from "./mailbox-messages";

describe("flashFromSearchParams", () => {
  it("tells the user a mailbox connected twice at once is ready", () => {
    expect(flashFromSearchParams({ error: "already_connected" })).toEqual({
      tone: "info",
      message:
        "This mailbox was already connected by another sign-in that finished first. It is ready to use.",
    });
  });

  it("returns nothing without a known flag", () => {
    expect(flashFromSearchParams({})).toBeNull();
    expect(flashFromSearchParams({ connected: "yahoo" })).toBeNull();
  });

  it("confirms connections and disconnections", () => {
    expect(flashFromSearchParams({ connected: "gmail" })).toEqual({
      tone: "success",
      message:
        "Gmail connected. Replywise can now read your mail and save drafts — it never sends email without your confirmation.",
    });
    expect(flashFromSearchParams({ disconnected: "gmail" })?.tone).toBe("success");
  });

  it("tells Outlook users to remove access themselves", () => {
    const flash = flashFromSearchParams({ disconnected: "outlook", manual: "1" });
    expect(flash?.tone).toBe("info");
    expect(flash?.message).toContain("account.microsoft.com");
    expect(flash?.message).not.toContain("google");
  });

  it("tells Gmail users where to remove access when revocation failed", () => {
    const flash = flashFromSearchParams({ disconnected: "gmail", manual: "1" });
    expect(flash?.tone).toBe("info");
    expect(flash?.message).toBe(
      "Gmail disconnected and its data deleted. To also remove Replywise's access, visit myaccount.google.com/permissions.",
    );
    expect(flash?.message).not.toContain("microsoft");
  });

  it("explains every connect failure without echoing raw input", () => {
    for (const reason of [
      "not_configured",
      "invalid_state",
      "expired_state",
      "provider_mismatch",
      "access_denied",
      "missing_scopes",
      "provider_error",
    ]) {
      const flash = flashFromSearchParams({ error: reason });
      expect(flash?.tone).toBe("error");
      expect(flash?.message.length).toBeGreaterThan(10);
    }
    const unknown = flashFromSearchParams({ error: "<script>alert(1)</script>" });
    expect(unknown?.message).not.toContain("<script>");
  });

  it("falls back to the generic message for Object.prototype keys", () => {
    for (const key of ["__proto__", "constructor", "toString"]) {
      const flash = flashFromSearchParams({ error: key });
      expect(flash?.tone).toBe("error");
      expect(typeof flash?.message).toBe("string");
      expect(flash?.message).toBe("Something went wrong while connecting. Please try again.");
    }
  });

  it("uses the first value when a parameter repeats", () => {
    expect(flashFromSearchParams({ connected: ["outlook", "gmail"] })?.message).toMatch(/^Outlook/);
  });
});

describe("mailbox settings explanations", () => {
  it("says why a connect button is disabled", () => {
    expect(notConfiguredText("outlook")).toBe(
      "Outlook isn't set up on this server yet (its OAuth client ID and secret are missing).",
    );
  });

  it("explains a mailbox that needs reauthorisation and what to do", () => {
    expect(reauthExplanation("gmail", true)).toBe(
      "Gmail stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing. Click Reconnect and sign in again to resume.",
    );
    expect(reauthExplanation("outlook", false)).toBe(
      "Outlook stopped accepting Replywise's access (it was revoked or expired), so this mailbox is not syncing. Reconnecting needs Outlook to be set up on this server first.",
    );
  });
});
