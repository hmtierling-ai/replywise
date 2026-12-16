import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildNavItems } from "./nav-items";
import { NavLinks, NavLinksView } from "./nav-links";

vi.mock("next/navigation", () => ({ usePathname: () => "/inbox/needs-reply" }));

describe("NavLinks", () => {
  it("marks only the current view as the current page", () => {
    render(<NavLinks items={buildNavItems()} label="Mailbox views" />);
    expect(screen.getByRole("link", { name: "Needs Reply" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "All mail" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("navigation", { name: "Mailbox views" })).toBeInTheDocument();
  });

  it("numbers the views as an index, outside the link names, and inverts the current one", () => {
    render(<NavLinks items={buildNavItems()} label="Mailbox views" numbered />);
    const allMail = screen.getByRole("link", { name: "All mail" });
    expect(allMail).toHaveTextContent(/^01All mail$/);
    const current = screen.getByRole("link", { name: "Needs Reply" });
    expect(current).toHaveTextContent(/^04Needs Reply$/);
    expect(current).toHaveClass("bg-primary", "text-primary-foreground");
    expect(allMail).not.toHaveClass("bg-primary");
    // No icons any more.
    expect(allMail.querySelector("svg")).toBeNull();
  });

  it("leaves an un-numbered list un-numbered", () => {
    render(<NavLinks items={buildNavItems()} label="Mailbox views" />);
    expect(screen.getByRole("link", { name: "All mail" })).toHaveTextContent(/^All mail$/);
  });
});

describe("NavLinksView counts", () => {
  it("shows a visual count badge and announces the exact count in the link name", () => {
    render(
      <NavLinksView
        items={buildNavItems()}
        label="Mailbox views"
        pathname="/inbox"
        counts={{
          inbox: 12,
          other: 150,
          categories: {
            urgent: 0,
            important: 1,
            needs_reply: 2,
            informational: 0,
            low_priority: 0,
          },
        }}
      />,
    );
    expect(screen.getByRole("link", { name: "Other, 150 threads" })).toHaveTextContent("99+");
    expect(screen.getByRole("link", { name: "Needs Reply, 2 threads" })).toHaveTextContent("2");
    expect(screen.getByRole("link", { name: "All mail, 12 threads" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Important, 1 thread" })).toBeInTheDocument();
    const urgent = screen.getByRole("link", { name: "Urgent" });
    expect(urgent).not.toHaveTextContent(/\d/);
    // The dotted leader only runs to a count.
    expect(urgent.querySelector("[data-slot=leader]")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Other, 150 threads" }).querySelector("[data-slot=leader]"),
    ).not.toBeNull();
  });
});
