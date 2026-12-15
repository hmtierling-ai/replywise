import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/search", search: "q=bill" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { ThreadRowLink } from "./thread-row-link";

beforeEach(() => {
  nav.pathname = "/search";
  nav.search = "q=bill";
});

describe("ThreadRowLink", () => {
  it("opens the thread in the pane and keeps the search", () => {
    render(
      <ThreadRowLink
        threadId="t1"
        unread={false}
        row={{ sender: "Row", subject: "Hi", time: "9:00" }}
      />,
    );
    const link = screen.getByRole("link", { name: /Row/ });
    expect(link).toHaveAttribute("href", "/search?q=bill&open=t1");
    expect(link).not.toHaveAttribute("aria-current");
  });

  it("marks the opened row", () => {
    nav.search = "q=bill&open=t1";
    render(
      <ThreadRowLink threadId="t1" unread row={{ sender: "Row", subject: "Hi", time: "9:00" }} />,
    );
    const link = screen.getByRole("link", { name: /Row/ });
    expect(link).toHaveAttribute("aria-current", "true");
    expect(link).toHaveAttribute("data-unread", "true");
    // The open row is inverted and its unread dot flips to the inverse color.
    expect(link).toHaveClass("bg-primary");
    expect(screen.getByRole("img", { name: "Unread" })).toHaveClass("bg-primary-foreground");
  });
});
