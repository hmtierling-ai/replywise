// @vitest-environment node
import type { JobQueue } from "@replywise/queue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boundedQueue, ENQUEUE_TIMEOUT_MS, QueueUnavailableError } from "./bounded-queue";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";

function fakeQueue(enqueue: () => Promise<void>): JobQueue {
  return {
    enqueue: vi.fn(enqueue),
    scheduleRepeating: vi.fn(),
    removeRepeating: vi.fn(),
    listRepeating: vi.fn(),
    removeJob: vi.fn(async () => undefined),
    close: vi.fn(),
  } as unknown as JobQueue;
}

afterEach(() => vi.useRealTimers());

describe("boundedQueue", () => {
  it("passes a fast enqueue through", async () => {
    const inner = fakeQueue(async () => undefined);
    await expect(
      boundedQueue(inner).enqueue("thread.summarize", { threadId: THREAD_ID }, { jobId: "j" }),
    ).resolves.toBeUndefined();
    expect(inner.enqueue).toHaveBeenCalledWith(
      "thread.summarize",
      { threadId: THREAD_ID },
      { jobId: "j" },
    );
  });

  it("gives up after 5 seconds instead of hanging the request", async () => {
    vi.useFakeTimers();
    const queue = boundedQueue(fakeQueue(() => new Promise<void>(() => undefined)));
    const pending = queue.enqueue("thread.summarize", { threadId: THREAD_ID });
    const assertion = expect(pending).rejects.toBeInstanceOf(QueueUnavailableError);
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);
    await assertion;
  });

  it("maps a Redis failure to QueueUnavailableError", async () => {
    await expect(
      boundedQueue(fakeQueue(async () => Promise.reject(new Error("redis down")))).enqueue(
        "thread.summarize",
        { threadId: THREAD_ID },
      ),
    ).rejects.toBeInstanceOf(QueueUnavailableError);
  });

  it("swallows a Redis failure that arrives after the timeout", async () => {
    vi.useFakeTimers();
    let rejectAdd: (error: Error) => void = () => undefined;
    const inner = fakeQueue(
      () =>
        new Promise<void>((_, reject) => {
          rejectAdd = reject;
        }),
    );
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const outcome = vi.fn();
      const pending = boundedQueue(inner)
        .enqueue("thread.summarize", { threadId: THREAD_ID })
        .then(
          () => outcome("resolved"),
          (error: unknown) => outcome(error),
        );
      await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS + 1);
      await pending;
      // The bounded call already answered with the timeout error...
      expect(outcome).toHaveBeenCalledTimes(1);
      expect(outcome.mock.calls[0]?.[0]).toBeInstanceOf(QueueUnavailableError);

      // ...then Redis fails late: no unhandled rejection and no second outcome.
      rejectAdd(new Error("redis down late"));
      vi.useRealTimers();
      // unhandledRejection fires once the microtask queue drains; one macrotask covers it.
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
      expect(outcome).toHaveBeenCalledTimes(1);
      expect(inner.enqueue).toHaveBeenCalledTimes(1);
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("bounds removeJob too, so a hung Redis cannot stall an undo", async () => {
    vi.useFakeTimers();
    const inner = fakeQueue(async () => undefined);
    vi.mocked(inner.removeJob).mockImplementation(() => new Promise<void>(() => undefined));
    const pending = boundedQueue(inner).removeJob("send", "job-1");
    const assertion = expect(pending).rejects.toBeInstanceOf(QueueUnavailableError);
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);
    await assertion;
    expect(inner.removeJob).toHaveBeenCalledWith("send", "job-1");
  });

  it("keeps the other queue methods", async () => {
    const inner = fakeQueue(async () => undefined);
    await boundedQueue(inner).removeJob("send", "job-1");
    expect(inner.removeJob).toHaveBeenCalledWith("send", "job-1");
  });
});
