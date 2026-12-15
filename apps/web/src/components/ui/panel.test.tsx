import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Panel, PanelBody, PanelFooter, PanelHeader } from "./panel";

describe("Panel", () => {
  it("renders header parts with the chosen heading level", () => {
    render(
      <Panel>
        <PanelHeader eyebrow="Account" title="Sign in" titleAs="h1" description="Welcome back" />
        <PanelBody>body</PanelBody>
        <PanelFooter>footer</PanelFooter>
      </Panel>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Account").className).toContain("text-label");
    expect(screen.getByText("Welcome back").className).toContain("text-meta");
    expect(screen.getByText("body")).toBeInTheDocument();
    expect(screen.getByText("footer")).toBeInTheDocument();
  });
  it("has no shadow and a 1px border", () => {
    render(<Panel data-testid="p" />);
    const panel = screen.getByTestId("p");
    expect(panel.className).toContain("border");
    expect(panel.className).not.toMatch(/shadow|ring-/);
  });
});
