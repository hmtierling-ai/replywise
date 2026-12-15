import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chip } from "./chip";

describe("Chip", () => {
  it("renders a span in the neutral variant by default", () => {
    render(<Chip>Important</Chip>);
    const chip = screen.getByText("Important");
    expect(chip.tagName).toBe("SPAN");
    expect(chip).toHaveAttribute("data-variant", "neutral");
    expect(chip.className).toContain("text-label");
  });
  it.each(["accent", "outline", "danger"] as const)("supports %s", (variant) => {
    render(<Chip variant={variant}>x</Chip>);
    expect(screen.getByText("x")).toHaveAttribute("data-variant", variant);
  });
});
