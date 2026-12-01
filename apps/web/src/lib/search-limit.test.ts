import { describe, expect, it } from "vitest";
import {
  acquireGmailSearchSlot,
  countGmailRequest,
  GMAIL_SEARCHES_PER_MINUTE,
} from "./search-limit";
import { memoryStore } from "./search-limit.testing";

const NOW = Date.UTC(2026, 10, 25, 12, 0, 0);

describe("acquireGmailSearchSlot", () => {
  it("allows one search at a time per user", async () => {
    const store = memoryStore();
    const first = await acquireGmailSearchSlot(store, "u1", NOW);
    expect(first.ok).toBe(true);
    expect((await acquireGmailSearchSlot(store, "u1", NOW)).ok).toBe(false);
    expect((await acquireGmailSearchSlot(store, "u2", NOW)).ok).toBe(true);
    if (first.ok) await first.release();
    expect((await acquireGmailSearchSlot(store, "u1", NOW)).ok).toBe(true);
  });

  it("rethrows a failed count without keeping the user's lock", async () => {
    const store = memoryStore();
    store.increment = async () => {
      throw new Error("redis limiter increment failed");
    };
    await expect(acquireGmailSearchSlot(store, "u1", NOW)).rejects.toThrow();
    expect(store.keys.size).toBe(0);
  });

  it("allows 30 Gmail requests per minute, then refuses until the next minute", async () => {
    const store = memoryStore();
    for (let i = 0; i < GMAIL_SEARCHES_PER_MINUTE; i++) {
      expect(await countGmailRequest(store, "u1", NOW)).toBe(true);
    }
    const refused = await acquireGmailSearchSlot(store, "u1", NOW);
    expect(refused.ok).toBe(false);
    // The refused attempt released its lock.
    expect([...store.keys.keys()].some((k) => k.includes(":lock:"))).toBe(false);
    expect((await acquireGmailSearchSlot(store, "u1", NOW + 60_000)).ok).toBe(true);
  });

  it("releases only its own lock, never a newer search's", async () => {
    const store = memoryStore();
    const slow = await acquireGmailSearchSlot(store, "u1", NOW, "token-a");
    expect(slow.ok).toBe(true);
    // The slow search's lock expired and a second search took the slot.
    store.keys.delete("rw:gmail-search:lock:u1");
    expect((await acquireGmailSearchSlot(store, "u1", NOW, "token-b")).ok).toBe(true);
    if (slow.ok) await slow.release();
    expect(store.keys.get("rw:gmail-search:lock:u1")).toBe("token-b");
    expect((await acquireGmailSearchSlot(store, "u1", NOW, "token-c")).ok).toBe(false);
  });
});
