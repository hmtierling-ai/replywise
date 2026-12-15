import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TokenSwatch } from "./token-swatch";

describe("TokenSwatch", () => {
  it("shows the live value of the CSS variable and its contrast", async () => {
    document.documentElement.style.setProperty("--paper-100", "#f1eee7");
    document.documentElement.style.setProperty("--ink-900", "#232323");
    render(<TokenSwatch name="ink-900" against="paper-100" />);
    expect(await screen.findByText("#232323")).toBeInTheDocument();
    expect(await screen.findByText("13.56:1")).toBeInTheDocument();
    expect(screen.getByText("--ink-900")).toBeInTheDocument();
  });
});
