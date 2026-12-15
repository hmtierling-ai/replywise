import { beforeEach, describe, expect, it } from "vitest";
import { lastListPath, rememberListPath } from "./last-list";

beforeEach(() => window.sessionStorage.clear());

describe("last list path", () => {
  it("remembers list pages only and falls back to the inbox", () => {
    expect(lastListPath()).toBe("/inbox");
    rememberListPath("/other?tab=social");
    expect(lastListPath()).toBe("/other?tab=social");
    rememberListPath("/search?q=invoice");
    expect(lastListPath()).toBe("/search?q=invoice");
    for (const bad of [
      "//evil.example",
      "https://evil.example/inbox",
      "/settings/ai",
      "/inboxes",
    ]) {
      rememberListPath(bad);
      expect(lastListPath(), bad).toBe("/search?q=invoice");
    }
    window.sessionStorage.setItem("rw:last-list", "//evil.example");
    expect(lastListPath()).toBe("/inbox");
  });

  it("forgets the opened thread when remembering a list", () => {
    rememberListPath("/search?q=a&open=11111111-1111-4111-8111-111111111111");
    expect(lastListPath()).toBe("/search?q=a");
  });
});
