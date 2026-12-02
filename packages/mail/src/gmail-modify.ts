import { requestJson } from "./http";
import type { FetchLike } from "./types";

const GMAIL_ORIGIN = "https://gmail.googleapis.com";

/**
 * Moves Gmail threads to and from Trash (gmail.modify, spec M8 §2.2). Deliberately has no
 * delivery, label-editing or permanent-delete capability: Trash stays recoverable for 30 days.
 */
export interface GmailModifyApi {
  trashThread(threadId: string): Promise<void>;
  untrashThread(threadId: string): Promise<void>;
}

export type GmailModifyFactory = (accessToken: string) => GmailModifyApi;

export interface GmailModifyOptions {
  /** Origin override (no path), e.g. a local fake for e2e. Defaults to Google. */
  baseUrl?: string;
  fetch?: FetchLike;
}

export function createGmailModifyApi(
  accessToken: string,
  options: GmailModifyOptions = {},
): GmailModifyApi {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const base = `${(options.baseUrl ?? GMAIL_ORIGIN).replace(/\/+$/, "")}/gmail/v1/users/me/threads`;
  async function post(threadId: string, action: "trash" | "untrash"): Promise<void> {
    // The response is the thread resource; only success matters. Errors carry the path only.
    await requestJson(
      fetchImpl,
      "POST",
      `${base}/${encodeURIComponent(threadId)}/${action}`,
      accessToken,
      {},
    );
  }
  return {
    trashThread: (threadId) => post(threadId, "trash"),
    untrashThread: (threadId) => post(threadId, "untrash"),
  };
}
