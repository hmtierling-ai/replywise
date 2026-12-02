import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lastListPath } from "@/lib/last-list";
import { RowCheckbox, ThreadSelection } from "./thread-selection";
import { TrashToastProvider } from "./trash-toast";

const { trashThreadsAction, refresh } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction,
  untrashThreadsAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

function renderList(trashableIds: string[] = ["a", "b"], showReconnectHint = false) {
  render(
    <TrashToastProvider>
      <input aria-label="Notes" />
      <ThreadSelection trashableIds={trashableIds} showReconnectHint={showReconnectHint}>
        <ul>
          {["a", "b", "c"].map((id) => (
            <li key={id}>
              <RowCheckbox threadId={id} label={`Thread ${id}`} />
            </li>
          ))}
        </ul>
      </ThreadSelection>
    </TrashToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("ThreadSelection", () => {
  it("selects every deletable row on the page and deletes them", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: ["a", "b"], failed: [] });
    renderList();
    expect(screen.getByRole("checkbox", { name: "Select Thread c" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: ["a", "b"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("2 conversations moved to Trash"),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("deletes the selection with #, but not while typing", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: ["b"], failed: [] });
    renderList();
    const row = screen.getByRole("checkbox", { name: "Select Thread b" });
    await userEvent.click(row);
    const notes = screen.getByRole("textbox", { name: "Notes" });
    await userEvent.click(notes);
    await userEvent.keyboard("#");
    expect(notes).toHaveValue("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
    row.focus();
    await userEvent.keyboard("#");
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: ["b"] });
  });

  it("links to Settings → Mailboxes when a mailbox must be reconnected", () => {
    renderList([], true);
    expect(screen.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toHaveAttribute(
      "href",
      "/settings/mailboxes",
    );
    expect(screen.getByRole("button", { name: "Delete selected" })).toHaveAccessibleDescription(
      "Reconnect Gmail to allow deleting",
    );
  });

  it("remembers the list the user is on", () => {
    window.history.pushState({}, "", "/other?tab=social");
    renderList();
    expect(lastListPath()).toBe("/other?tab=social");
  });
});
