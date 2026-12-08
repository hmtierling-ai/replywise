import { describe, expect, it } from "vitest";
import { memoryStore } from "./search-limit.testing";
import { countTrashOperations, TRASH_OPERATIONS_PER_MINUTE } from "./trash-limit";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);

describe("countTrashOperations", () => {
  it("allows 60 thread operations per user per minute, counted by size", async () => {
    const store = memoryStore();
    expect(await countTrashOperations(store, "u1", 50, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 10, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 1, NOW)).toBe(false);
    expect(await countTrashOperations(store, "u2", TRASH_OPERATIONS_PER_MINUTE, NOW)).toBe(true);
    expect(await countTrashOperations(store, "u1", 1, NOW + 60_000)).toBe(true);
  });

  it("rethrows a failed count so callers fail closed", async () => {
    const store = memoryStore();
    store.incrementBy = async () => {
      throw new Error("redis limiter increment failed");
    };
    await expect(countTrashOperations(store, "u1", 1, NOW)).rejects.toThrow();
  });
});
