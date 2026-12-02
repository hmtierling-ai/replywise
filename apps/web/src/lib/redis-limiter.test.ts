import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@replywise/queue", () => ({ createProducerConnection: () => ({}) }));
vi.mock("./env", () => ({ getEnv: () => ({ REDIS_URL: "redis://x" }) }));

import { COMPARE_AND_DELETE, getLimiterStore, READY_TIMEOUT_MS, ready } from "./redis-limiter";

class FakeRedis extends EventEmitter {
  status = "connecting";
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ready", () => {
  it("returns at once when already ready", async () => {
    const redis = new FakeRedis();
    redis.status = "ready";
    await expect(ready(redis)).resolves.toBeUndefined();
  });

  it("resolves when the connection becomes ready and removes its listeners", async () => {
    const redis = new FakeRedis();
    const pending = ready(redis);
    redis.emit("ready");
    await expect(pending).resolves.toBeUndefined();
    expect(redis.listenerCount("ready")).toBe(0);
    expect(redis.listenerCount("error")).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects at once when the connection has ended", async () => {
    const redis = new FakeRedis();
    redis.status = "end";
    await expect(ready(redis)).rejects.toThrow("closed");
  });

  it("rejects when nothing happens within the timeout and cleans up", async () => {
    const redis = new FakeRedis();
    const pending = ready(redis);
    const assertion = expect(pending).rejects.toThrow("not ready in time");
    await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS);
    await assertion;
    expect(redis.listenerCount("ready")).toBe(0);
    expect(redis.listenerCount("error")).toBe(0);
  });
});

describe("getLimiterStore increment", () => {
  function storeWith(results: Array<[Error | null, unknown]> | null) {
    const multi = { incr: () => multi, pexpire: () => multi, exec: async () => results };
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      multi: () => multi,
    };
    return getLimiterStore();
  }
  afterEach(() => {
    delete (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis;
  });

  it("returns the counter INCR reported", async () => {
    await expect(
      storeWith([
        [null, 3],
        [null, 1],
      ]).increment("k", 1_000),
    ).resolves.toBe(3);
  });

  it("fails closed when INCR reports an error or no result", async () => {
    await expect(
      storeWith([
        [new Error("WRONGTYPE"), null],
        [null, 1],
      ]).increment("k", 1_000),
    ).rejects.toThrow();
    await expect(storeWith(null).increment("k", 1_000)).rejects.toThrow();
  });
});

describe("getLimiterStore lock", () => {
  afterEach(() => {
    delete (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis;
  });

  it("stores the owner token with NX and a TTL", async () => {
    const set = vi.fn(async () => "OK");
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      set,
    };
    await expect(getLimiterStore().setIfAbsent("lock", "tok", 30_000)).resolves.toBe(true);
    expect(set).toHaveBeenCalledWith("lock", "tok", "PX", 30_000, "NX");
  });

  it("releases with an atomic compare-and-delete on the owner token", async () => {
    const evalScript = vi.fn(async () => 1);
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      eval: evalScript,
    };
    await expect(getLimiterStore().removeIfEquals("lock", "tok")).resolves.toBe(true);
    expect(evalScript).toHaveBeenCalledWith(COMPARE_AND_DELETE, 1, "lock", "tok");
    evalScript.mockResolvedValueOnce(0);
    await expect(getLimiterStore().removeIfEquals("lock", "tok")).resolves.toBe(false);
  });
});

describe("getLimiterStore incrementBy", () => {
  function storeWith(results: Array<[Error | null, unknown]> | null) {
    const calls: unknown[][] = [];
    const multi = {
      incrby: (...args: unknown[]) => {
        calls.push(["incrby", ...args]);
        return multi;
      },
      pexpire: (...args: unknown[]) => {
        calls.push(["pexpire", ...args]);
        return multi;
      },
      exec: async () => results,
    };
    (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis = {
      status: "ready",
      multi: () => multi,
    };
    return { store: getLimiterStore(), calls };
  }
  afterEach(() => {
    delete (globalThis as { replywiseLimiterRedis?: unknown }).replywiseLimiterRedis;
  });

  it("adds the amount with INCRBY and sets the TTL", async () => {
    const { store, calls } = storeWith([
      [null, 12],
      [null, 1],
    ]);
    await expect(store.incrementBy("k", 5, 120_000)).resolves.toBe(12);
    expect(calls).toEqual([
      ["incrby", "k", 5],
      ["pexpire", "k", 120_000],
    ]);
  });

  it("fails closed when INCRBY reports an error or no result", async () => {
    await expect(
      storeWith([
        [new Error("WRONGTYPE"), null],
        [null, 1],
      ]).store.incrementBy("k", 1, 1_000),
    ).rejects.toThrow();
    await expect(storeWith(null).store.incrementBy("k", 1, 1_000)).rejects.toThrow();
  });
});
