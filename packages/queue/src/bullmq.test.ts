import { describe, expect, it } from "vitest";
import { createProducerConnection, createRedisConnection } from "./bullmq";

// Railway's private DNS resolves IPv4 and IPv6; ioredis needs family 0 to use both.
describe("Redis connection factories", () => {
  it.each([
    ["worker", createRedisConnection],
    ["producer", createProducerConnection],
  ])("%s connections resolve any address family", (_name, create) => {
    const redis = create("redis://127.0.0.1:1");
    try {
      expect(redis.options.family).toBe(0);
    } finally {
      redis.disconnect();
    }
  });
});
