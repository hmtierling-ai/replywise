// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LimiterStore } from "@/lib/search-limit";
import { memoryStore } from "@/lib/search-limit.testing";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const BOX = "44444444-4444-4444-8444-444444444444";

const { store, moveThreads, insertAuditLog, warn, revalidatePath } = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  store: { current: null as LimiterStore | null },
  moveThreads: vi.fn(),
  insertAuditLog: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/redis-limiter", () => ({ getLimiterStore: () => store.current }));
vi.mock("@/lib/sync", () => ({ getTrashDeps: () => ({ deps: true }) }));
vi.mock("@/lib/mailbox", () => ({ requestContext: () => ({ ip: "10.0.0.1", userAgent: "ua" }) }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: vi.fn(), warn, error: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@replywise/db", () => ({ insertAuditLog }));
vi.mock("@replywise/sync", () => ({ moveThreads }));

import { trashThreadsAction, untrashThreadsAction } from "./trash-actions";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  store.current = memoryStore();
  insertAuditLog.mockResolvedValue(undefined);
  moveThreads.mockResolvedValue({ done: [A], failed: [], mailAccountIds: [BOX] });
});

describe("trashThreadsAction", () => {
  it("moves the threads, audits ids only and returns fixed codes", async () => {
    moveThreads.mockResolvedValue({
      done: [A],
      failed: [{ id: B, code: "send_in_progress" }],
      mailAccountIds: [BOX],
    });
    const result = await trashThreadsAction({ threadIds: [A, B] });
    expect(result).toEqual({ trashed: [A], failed: [{ id: B, code: "send_in_progress" }] });
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A, B], direction: "trash" },
    );
    expect(insertAuditLog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        userId: "user-1",
        action: "threads.trashed",
        metadata: { count: 1, mailAccountIds: [BOX] },
        ip: "10.0.0.1",
      }),
    );
  });

  it("ignores empty, oversized or malformed input and reports bad ids as not allowed", async () => {
    for (const input of [
      { threadIds: [] },
      { threadIds: Array.from({ length: 51 }, () => A) },
      { threadIds: "x" },
      null,
    ]) {
      expect(await trashThreadsAction(input as unknown as { threadIds: string[] })).toEqual({
        trashed: [],
        failed: [],
      });
    }
    expect(moveThreads).not.toHaveBeenCalled();
    const result = await trashThreadsAction({ threadIds: ["../x", A] });
    expect(result.failed).toEqual([{ id: "../x", code: "not_allowed" }]);
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A], direction: "trash" },
    );
  });

  it("refuses everything over 60 operations a minute without calling Gmail", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T12:00:10Z"));
    const ids = Array.from(
      { length: 50 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    await trashThreadsAction({ threadIds: ids });
    moveThreads.mockClear();
    const result = await trashThreadsAction({ threadIds: ids.slice(0, 11) });
    expect(result.trashed).toEqual([]);
    expect(result.failed).toHaveLength(11);
    expect(result.failed.every((f) => f.code === "rate_limited")).toBe(true);
    expect(moveThreads).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter is down", async () => {
    store.current = memoryStore();
    store.current.incrementBy = async () => {
      throw new Error("redis down");
    };
    expect(await trashThreadsAction({ threadIds: [A] })).toEqual({
      trashed: [],
      failed: [{ id: A, code: "rate_limited" }],
    });
    expect(moveThreads).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith({ error: { name: "Error" } }, "trash limiter unavailable");
  });

  it("reports gmail_error for every id when the move fails unexpectedly, and audits nothing", async () => {
    moveThreads.mockRejectedValue(Object.assign(new Error("secret"), { name: "PostgresError" }));
    expect(await trashThreadsAction({ threadIds: [A, B] })).toEqual({
      trashed: [],
      failed: [
        { id: A, code: "gmail_error" },
        { id: B, code: "gmail_error" },
      ],
    });
    expect(insertAuditLog).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates the app layout only when something moved", async () => {
    await trashThreadsAction({ threadIds: [A] });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    revalidatePath.mockClear();
    moveThreads.mockResolvedValue({
      done: [],
      failed: [{ id: A, code: "not_allowed" }],
      mailAccountIds: [],
    });
    await trashThreadsAction({ threadIds: [A] });
    store.current = memoryStore();
    store.current.incrementBy = async () => 99;
    await trashThreadsAction({ threadIds: [B] });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("untrashThreadsAction", () => {
  it("restores threads and audits threads.untrashed", async () => {
    expect(await untrashThreadsAction({ threadIds: [A] })).toEqual({ restored: [A], failed: [] });
    expect(moveThreads).toHaveBeenCalledWith(
      { deps: true },
      { userId: "user-1", threadIds: [A], direction: "untrash" },
    );
    expect(insertAuditLog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ action: "threads.untrashed" }),
    );
  });

  it("does not use the rate-limit budget, so Undo works right after a 50-thread trash", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T12:00:10Z"));
    const ids = Array.from(
      { length: 50 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    moveThreads.mockResolvedValue({ done: ids, failed: [], mailAccountIds: [BOX] });
    await trashThreadsAction({ threadIds: ids });
    const incrementBy = vi.spyOn(store.current as LimiterStore, "incrementBy");
    const result = await untrashThreadsAction({ threadIds: ids });
    expect(result).toEqual({ restored: ids, failed: [] });
    expect(incrementBy).not.toHaveBeenCalled();
  });
});
