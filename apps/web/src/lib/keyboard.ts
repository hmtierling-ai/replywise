import { useEffect, useRef } from "react";

const NON_TEXT_INPUTS = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "range",
  "color",
]);

/** True while the user is typing: text inputs, textareas, selects and editable content. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/** Single-key shortcut on window; ignored while typing, with Ctrl/Meta/Alt, or when already handled. */
export function useKeyShortcut(key: string, handler: () => void, enabled = true): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.key !== key || event.metaKey) return;
      // Windows reports AltGr (needed to type # on many layouts) as Ctrl+Alt.
      const altGraph = event.getModifierState?.("AltGraph") ?? false;
      if ((event.ctrlKey || event.altKey) && !altGraph) return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      latest.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [key, enabled]);
}
