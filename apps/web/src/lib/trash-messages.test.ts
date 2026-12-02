import { describe, expect, it } from "vitest";
import { describeTrashResult, describeUndoResult } from "./trash-messages";

describe("describeTrashResult", () => {
  it("says what moved, then counts the rest by reason", () => {
    expect(describeTrashResult({ trashed: ["a"], failed: [] })).toBe("Moved to Trash");
    expect(describeTrashResult({ trashed: ["a", "b"], failed: [] })).toBe(
      "2 conversations moved to Trash",
    );
    expect(
      describeTrashResult({
        trashed: ["a", "b"],
        failed: [
          { id: "c", code: "send_in_progress" },
          { id: "d", code: "gmail_error" },
          { id: "e", code: "gmail_error" },
        ],
      }),
    ).toBe(
      "2 conversations moved to Trash. Not moved: Cancel the scheduled send first (1); Gmail did not respond — try again (2)",
    );
    expect(describeTrashResult({ trashed: [], failed: [{ id: "a", code: "rate_limited" }] })).toBe(
      "Nothing moved to Trash. Not moved: Too many deletions — try again in a minute (1)",
    );
  });
});

describe("describeUndoResult", () => {
  it("says what came back", () => {
    expect(describeUndoResult({ restored: ["a"], failed: [] })).toBe("Restored from Trash");
    expect(describeUndoResult({ restored: ["a", "b"], failed: [] })).toBe(
      "2 conversations restored",
    );
    expect(describeUndoResult({ restored: [], failed: [{ id: "a", code: "needs_reauth" }] })).toBe(
      "Nothing restored. Not restored: Reconnect Gmail in Settings → Mailboxes (1)",
    );
  });
});
