import { describe, expect, it } from "vitest";
import { createGmailModifyApi } from "./gmail-modify";
import { ProviderHttpError } from "./http";
import type { FetchLike } from "./types";

function fakeFetch(status: number, body: unknown = { id: "t1" }) {
  const calls: Array<{
    method: string | undefined;
    url: string;
    auth: string | undefined;
    body?: unknown;
  }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      method: init?.method,
      url: String(url),
      auth: (init?.headers as Record<string, string> | undefined)?.authorization,
      ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) } : {}),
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
        body: {},
      },
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t1/untrash",
        auth: "Bearer tok",
        body: {},
      },
    ]);
  });

  it("adds and removes thread labels with POST .../modify and a JSON body", async () => {
    const { calls, fetchImpl } = fakeFetch(200);
    const api = createGmailModifyApi("tok", { fetch: fetchImpl });
    await expect(
      api.modifyThreadLabels("t/1", { addLabelIds: ["INBOX"] }),
    ).resolves.toBeUndefined();
    await api.modifyThreadLabels("t2", { addLabelIds: ["INBOX"], removeLabelIds: ["TRASH"] });
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t%2F1/modify",
        auth: "Bearer tok",
        body: { addLabelIds: ["INBOX"], removeLabelIds: [] },
      },
      {
        method: "POST",
        url: "https://gmail.googleapis.com/gmail/v1/users/me/threads/t2/modify",
        auth: "Bearer tok",
        body: { addLabelIds: ["INBOX"], removeLabelIds: ["TRASH"] },
      },
    ]);
  });

  it("reports a failed label change with the path only", async () => {
    const failing = createGmailModifyApi("tok", {
      fetch: fakeFetch(403, { error: { message: "secret subject" } }).fetchImpl,
    });
    const error = await failing
      .modifyThreadLabels("t1", { addLabelIds: ["INBOX"] })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect(error).toMatchObject({ status: 403, rateLimited: false });
    expect((error as ProviderHttpError).endpoint).toBe("/gmail/v1/users/me/threads/t1/modify");
    expect((error as ProviderHttpError).message).not.toContain("secret");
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
