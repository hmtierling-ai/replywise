import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlaceholderEditor } from "./placeholder-editor";
import { PlaceholderScope } from "./placeholder-scope";
import { SendControls } from "./send-controls";

vi.mock("@/app/(app)/thread/[id]/send-actions", () => ({ scheduleSendAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

function renderDraft(body: string) {
  render(
    <PlaceholderScope>
      <PlaceholderEditor
        id="draft-body-d1"
        name="body"
        defaultValue={body}
        rows={4}
        maxLength={20000}
      />
      <SendControls draftId="d1" savedBody={body} to="ada@example.com" subject="Re: Hi" />
    </PlaceholderScope>,
  );
}

describe("PlaceholderEditor", () => {
  it("highlights placeholders and lists them under the editor", () => {
    renderDraft("We reply until [date].");
    expect(screen.getByText("1 field to fill in: [date]")).toBeInTheDocument();
    const mark = document.querySelector("mark");
    expect(mark).toHaveTextContent("[date]");
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription("1 field to fill in: [date]");
  });

  it("disables Send until every placeholder is filled in", async () => {
    renderDraft("We reply until [date].");
    const send = screen.getByRole("button", { name: "Send…" });
    expect(send).toBeDisabled();
    expect(screen.getByText("Fill in [date] before sending")).toBeInTheDocument();

    const box = screen.getByRole("textbox");
    await userEvent.clear(box);
    await userEvent.type(box, "We reply until Friday.");
    expect(screen.queryByText(/field to fill in/)).not.toBeInTheDocument();
    expect(document.querySelector("mark")).toBeNull();
    expect(screen.getByRole("button", { name: "Send…" })).toBeEnabled();
  });
});
