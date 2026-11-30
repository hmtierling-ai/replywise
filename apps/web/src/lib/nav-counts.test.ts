import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { countThreadViews, logError } = vi.hoisted(() => ({
  countThreadViews: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("./logger", () => ({ getLogger: () => ({ error: logError }) }));
vi.mock("server-only", () => ({}));
vi.mock("@replywise/db", () => ({
  countThreadViews: (...args: unknown[]) => countThreadViews(...args),
}));
vi.mock("./auth", () => ({ getSession: async () => ({ user: { id: "user-1" } }) }));
vi.mock("next/navigation", () => ({
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_PRERENDER") throw error;
  },
}));
vi.mock("./db", () => ({ getDb: () => ({}) }));

import { loadNavCounts } from "./nav-counts";

afterEach(() => vi.restoreAllMocks());
beforeEach(() => logError.mockClear());

describe("loadNavCounts", () => {
  it("returns the counts on success", async () => {
    const counts = { inbox: 1, other: 2, categories: {} };
    countThreadViews.mockResolvedValueOnce(counts);
    expect(await loadNavCounts()).toBe(counts);
  });

  it("returns null and logs a fixed message with the error class only", async () => {
    countThreadViews.mockRejectedValueOnce(new Error("secret user-1 detail"));
    expect(await loadNavCounts()).toBeNull();
    expect(logError).toHaveBeenCalledWith({ error: { name: "Error" } }, "nav counts failed");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("secret");
  });

  it("rethrows Next.js control-flow errors without logging", async () => {
    countThreadViews.mockRejectedValueOnce(new Error("NEXT_PRERENDER"));
    await expect(loadNavCounts()).rejects.toThrow("NEXT_PRERENDER");
    expect(logError).not.toHaveBeenCalled();
  });
});
