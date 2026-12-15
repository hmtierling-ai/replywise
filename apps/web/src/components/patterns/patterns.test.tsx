import { render, screen } from "@testing-library/react";
import { CircleCheck } from "lucide-react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";
import { Eyebrow } from "./eyebrow";
import { FieldError } from "./field-error";
import { FormField } from "./form-field";
import { Notice } from "./notice";
import { PageHeader } from "./page-header";
import { SectionHeader } from "./section-header";

describe("patterns", () => {
  it("Eyebrow is a mono label", () => {
    render(<Eyebrow>Summary</Eyebrow>);
    expect(screen.getByText("Summary").className).toContain("text-label");
  });

  it("FieldError renders an alert only when there is a message", () => {
    const { rerender } = render(<FieldError>{null}</FieldError>);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<FieldError id="e">Wrong password</FieldError>);
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong password");
    expect(screen.getByRole("alert")).toHaveAttribute("id", "e");
  });

  it("FormField wires label, help and error to the control", () => {
    render(
      <FormField id="email" label="Email" help="We never share it" error="Required">
        {(describedBy) => <input id="email" aria-describedby={describedBy} />}
      </FormField>,
    );
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-describedby", "email-help email-error");
    expect(screen.getByText("We never share it")).toHaveAttribute("id", "email-help");
    expect(screen.getByRole("alert")).toHaveAttribute("id", "email-error");
  });

  it("FormField omits describedBy when there is no help or error", () => {
    render(
      <FormField id="n" label="Name">
        {(d) => <input id="n" aria-describedby={d} />}
      </FormField>,
    );
    expect(screen.getByLabelText("Name")).not.toHaveAttribute("aria-describedby");
  });

  it("SectionHeader renders a level-2 heading by default with its id", () => {
    render(<SectionHeader id="ai-key-heading" title="API key" description="Stored encrypted" />);
    expect(screen.getByRole("heading", { level: 2, name: "API key" })).toHaveAttribute(
      "id",
      "ai-key-heading",
    );
  });

  it("Notice uses status for info/warning and alert for danger", () => {
    const { rerender } = render(<Notice>Heads up</Notice>);
    expect(screen.getByRole("status")).toHaveTextContent("Heads up");
    rerender(<Notice tone="danger">Broken</Notice>);
    expect(screen.getByRole("alert")).toHaveTextContent("Broken");
    rerender(
      <Notice tone="info" icon={CircleCheck}>
        Saved
      </Notice>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("PageHeader renders the page h1", () => {
    render(<PageHeader title="Settings" actions={<button type="button">Do</button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Do" })).toBeInTheDocument();
  });

  it("EmptyState keeps the requested heading level", () => {
    render(<EmptyState headingAs="h1" title="No mailboxes connected" description="Connect one" />);
    expect(
      screen.getByRole("heading", { level: 1, name: "No mailboxes connected" }),
    ).toBeInTheDocument();
  });

  it("EmptyState framed uses the display style and a dashed frame", () => {
    render(<EmptyState framed title="All caught up" />);
    const heading = screen.getByRole("heading", { name: "All caught up" });
    expect(heading.className).toContain("text-display");
    expect(heading.closest("[data-framed]")?.className).toContain("border-dashed");
  });
});
