/** Search parameter holding the thread shown in the reading pane (spec M9 §1). */
export const OPEN_PARAM = "open";

/** The opened thread id from the search params; validation happens in the loader. */
export function parseOpenParam(raw: unknown): string | null {
  return typeof raw === "string" && raw.length > 0 && raw.length <= 64 ? raw : null;
}

/** The same list page with `open` set to `threadId` (or removed), keeping other parameters. */
export function openHref(pathname: string, search: string, threadId: string | null): string {
  const params = new URLSearchParams(search);
  if (threadId) params.set(OPEN_PARAM, threadId);
  else params.delete(OPEN_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** The thread to show after the open one is deleted: the next row, else the previous one. */
export function pickNeighbor(ids: readonly string[], openId: string): string | null {
  const index = ids.indexOf(openId);
  if (index === -1) return null;
  return ids[index + 1] ?? ids[index - 1] ?? null;
}
