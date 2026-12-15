import { OPEN_PARAM } from "./reading-pane";

const KEY = "rw:last-list";
/** Same-origin list pages only, so the value can never redirect elsewhere. */
const LIST_PATH = /^\/(?:inbox|other|sent|search)(?:[/?]|$)/;

/** Remembers the list the user is on, so the thread view can return there after Delete. */
export function rememberListPath(path: string): void {
  if (!LIST_PATH.test(path)) return;
  const url = new URL(path, "http://local");
  url.searchParams.delete(OPEN_PARAM);
  try {
    window.sessionStorage.setItem(KEY, url.pathname + url.search);
  } catch {
    // Storage blocked (private mode): Delete falls back to /inbox.
  }
}

export function lastListPath(): string {
  try {
    const value = window.sessionStorage.getItem(KEY);
    if (value && LIST_PATH.test(value)) return value;
  } catch {
    // Storage blocked: fall through to the inbox.
  }
  return "/inbox";
}
