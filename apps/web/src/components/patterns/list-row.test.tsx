import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chip } from "@/components/ui/chip";
import { ListRow, listRowFrameClass } from "./list-row";

const base = { sender: "Júlia", subject: "Project update", time: "20:15", snippet: "Hi team" };

describe("ListRow", () => {
  it("shows the unread dot with an accessible name", () => {
    render(<ListRow open={false} unread {...base} />);
    expect(screen.getByRole("img", { name: "Unread" }).className).toContain("bg-accent");
  });
  it("inverts colors when open", () => {
    render(<ListRow open unread {...base} reason="Asks for a reply" />);
    expect(screen.getByRole("img", { name: "Unread" }).className).toContain(
      "bg-primary-foreground",
    );
    expect(screen.getByText("Hi team").className).toContain("text-primary-foreground/70");
  });
  it("prefixes the reason for screen readers and shows the count", () => {
    render(<ListRow open={false} unread={false} {...base} count={3} reason="Asks for a reply" />);
    expect(screen.getByText("Why:")).toHaveClass("sr-only");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Unread" })).toBeNull();
  });

  it("re-colors chips for the inverted surface only when open", () => {
    const chip = <Chip variant="outline">Informational</Chip>;
    const { unmount } = render(<ListRow open unread={false} {...base} chips={chip} />);
    expect(screen.getByText("Informational").parentElement?.className).toContain(
      "[&_[data-slot=chip]]:text-primary-foreground",
    );
    unmount();
    render(<ListRow open={false} unread={false} {...base} chips={chip} />);
    expect(screen.getByText("Informational").parentElement?.className).not.toContain("data-slot");
  });
});

describe("listRowFrameClass", () => {
  it("inverts when open and tints on hover otherwise", () => {
    expect(listRowFrameClass({ open: true })).toBe("bg-primary text-primary-foreground");
    expect(listRowFrameClass({ open: false })).toBe("hover:bg-hover");
  });
});
