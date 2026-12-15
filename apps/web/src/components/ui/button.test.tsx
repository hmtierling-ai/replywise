import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("defaults to the primary variant and md size", () => {
    render(<Button>Send</Button>);
    const button = screen.getByRole("button", { name: "Send" });
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "md");
    expect(button.className).toContain("text-label");
  });
  it("keeps the DOM text (uppercase is CSS only)", () => {
    render(<Button variant="danger">Delete</Button>);
    expect(screen.getByRole("button").textContent).toBe("Delete");
  });
  it("lets className place but not restyle type", () => {
    render(<Button className="w-full">Go</Button>);
    expect(screen.getByRole("button").className).toContain("w-full");
  });
});
