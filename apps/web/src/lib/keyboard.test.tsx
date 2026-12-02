import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { isTypingTarget, useKeyShortcut } from "./keyboard";

function Shortcut({ onHash, enabled = true }: { onHash: () => void; enabled?: boolean }) {
  useKeyShortcut("#", onHash, enabled);
  return (
    <>
      <textarea aria-label="Reply draft" />
      <input aria-label="Pick" type="checkbox" />
    </>
  );
}

describe("useKeyShortcut", () => {
  it("fires outside text fields, including on a focused checkbox", async () => {
    const onHash = vi.fn();
    render(<Shortcut onHash={onHash} />);
    await userEvent.keyboard("#");
    screen.getByRole("checkbox", { name: "Pick" }).focus();
    await userEvent.keyboard("#");
    expect(onHash).toHaveBeenCalledTimes(2);
  });

  it("is ignored while typing and when disabled", async () => {
    const onHash = vi.fn();
    const { rerender } = render(<Shortcut onHash={onHash} />);
    const textarea = screen.getByRole("textbox", { name: "Reply draft" });
    await userEvent.click(textarea);
    await userEvent.keyboard("#");
    expect(textarea).toHaveValue("#");
    textarea.blur();
    rerender(<Shortcut onHash={onHash} enabled={false} />);
    await userEvent.keyboard("#");
    expect(onHash).not.toHaveBeenCalled();
  });
});

describe("useKeyShortcut guards", () => {
  it("ignores modifier keys and events another handler already took", () => {
    const onHash = vi.fn();
    render(<Shortcut onHash={onHash} />);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "#", ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "#", metaKey: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "#", altKey: true }));
    const handled = new KeyboardEvent("keydown", { key: "#", cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(onHash).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "#", cancelable: true }));
    expect(onHash).toHaveBeenCalledTimes(1);
  });
});

describe("useKeyShortcut on AltGr layouts", () => {
  it("fires for AltGr (reported as Ctrl+Alt on Windows) but not for real Ctrl+Alt", () => {
    const onHash = vi.fn();
    render(<Shortcut onHash={onHash} />);
    const altGr = new KeyboardEvent("keydown", {
      key: "#",
      ctrlKey: true,
      altKey: true,
      cancelable: true,
    });
    Object.defineProperty(altGr, "getModifierState", {
      value: (name: string) => name === "AltGraph",
    });
    window.dispatchEvent(altGr);
    expect(onHash).toHaveBeenCalledTimes(1);
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "#", ctrlKey: true, altKey: true, cancelable: true }),
    );
    const altGrWithMeta = new KeyboardEvent("keydown", {
      key: "#",
      ctrlKey: true,
      altKey: true,
      metaKey: true,
    });
    Object.defineProperty(altGrWithMeta, "getModifierState", {
      value: (name: string) => name === "AltGraph",
    });
    window.dispatchEvent(altGrWithMeta);
    expect(onHash).toHaveBeenCalledTimes(1);
  });
});

describe("isTypingTarget", () => {
  it("treats text fields and editable content as typing", () => {
    const text = document.createElement("input");
    const box = document.createElement("input");
    box.type = "checkbox";
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("select"))).toBe(true);
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
