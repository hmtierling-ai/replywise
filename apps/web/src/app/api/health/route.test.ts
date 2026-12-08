import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
}));

import { GET } from "./route";

describe("GET /api/health", () => {
  it("answers 200 {ok:true} without caching", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("does not depend on the database or Redis", () => {
    const source = readFileSync(path.join(import.meta.dirname, "route.ts"), "utf8");
    expect(source).not.toMatch(/@replywise\/(db|queue)|@\/lib\/(db|queue)/);
  });
});
