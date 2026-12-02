import { describe, expect, it } from "vitest";
import { createGmailModifyApi } from "./gmail-modify";
import { ProviderHttpError } from "./http";
import type { FetchLike } from "./types";

function fakeFetch(status: number, body: unknown = { id: "t1" }) {
  const calls: Array<{ method: string | undefined; url: string; auth: string | undefined }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      method: init?.method,
      url: String(url),
      auth: (init?.headers as Record<string, string> | undefined)?.authorization,
    });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetchImpl };
}

describe("createGmailModifyApi", () => {
  it("moves a thread to Trash and back with POST", async () => {
    const { calls, fetchImpl } = fakeFetch(200);
    const api = createGmailModifyApi("tok", { fetch: fetchImpl });
    await expect(api.trashThread("t/1")).resolves.toBeUndefined();
    await expect(api.untrashThread("t1")).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t%2F1/trash",
        auth: "Bearer tok",
      },
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t1/untrash",
        auth: "Bearer tok",
      },
    ]);
  });

  it("uses the e2e origin override", async () => {
    const { calls, fetchImpl } = fakeFetch(200);
    await createGmailModifyApi("tok", {
      fetch: fetchImpl,
      baseUrl: "http://127.0.0.1:4010/",
    }).trashThread("t1");
    expect(calls[0]?.url).toBe("http://127.0.0.1:4010/gmail/v1/users/me/threads/t1/trash");
  });

  it("throws ProviderHttpError with the path only and flags rate limits", async () => {
    const failing = createGmailModifyApi("tok", {
      fetch: fakeFetch(500, { error: { message: "secret subject" } }).fetchImpl,
    });
    const error = await failing.trashThread("t1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect((error as ProviderHttpError).endpoint).toBe("/gmail/v1/users/me/threads/t1/trash");
    expect((error as ProviderHttpError).message).not.toContain("secret");
    const limited = createGmailModifyApi("tok", { fetch: fakeFetch(429).fetchImpl });
    expect(await limited.untrashThread("t1").catch((e: unknown) => e)).toMatchObject({
      status: 429,
      rateLimited: true,
    });
  });
});
