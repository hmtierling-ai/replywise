import type { LimiterStore } from "./search-limit";

/** In-memory LimiterStore for unit tests (TTLs are ignored; tests move `now` instead). */
export function memoryStore(): LimiterStore & { keys: Map<string, string | number> } {
  const keys = new Map<string, string | number>();
  return {
    keys,
    async setIfAbsent(key, value) {
      if (keys.has(key)) return false;
      keys.set(key, value);
      return true;
    },
    async increment(key) {
      const current = keys.get(key);
      const next = (typeof current === "number" ? current : 0) + 1;
      keys.set(key, next);
      return next;
    },
    async incrementBy(key, amount) {
      const current = keys.get(key);
      const next = (typeof current === "number" ? current : 0) + amount;
      keys.set(key, next);
      return next;
    },
    async removeIfEquals(key, value) {
      if (keys.get(key) !== value) return false;
      keys.delete(key);
      return true;
    },
  };
}
