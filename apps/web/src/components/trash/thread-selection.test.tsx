import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lastListPath } from "@/lib/last-list";
import { RowCheckbox, ThreadSelection } from "./thread-selection";
import { TrashToastProvider } from "./trash-toast";

const { trashThreadsAction, refresh, location } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  refresh: vi.fn(),
  location: { pathname: "/inbox", search: "" },
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction,
  untrashThreadsAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));

function List({
  trashableIds = ["a", "b"],
  reconnectIds = [],
}: {
  trashableIds?: string[];
  reconnectIds?: string[];
}) {
  return (
    <TrashToastProvider>
      <input aria-label="Notes" />
      <ThreadSelection trashableIds={trashableIds} reconnectIds={reconnectIds}>
        <ul>
          {["a", "b", "c"].map((id) => (
            <li key={id}>
              <RowCheckbox threadId={id} label={`Thread ${id}`} />
            </li>
          ))}
        </ul>
      </ThreadSelection>
    </TrashToastProvider>
  );
}

function renderList(props: { trashableIds?: string[]; reconnectIds?: string[] } = {}) {
  return render(<List {...props} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  location.pathname = "/inbox";
  location.search = "";
});

describe("ThreadSelection", () => {
  it("selects every deletable row on the page and deletes them", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: ["a", "b"], failed: [] });
    renderList();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: ["a", "b"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("2 conversations moved to Trash"),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("shows no checkbox for rows of mailboxes that are not Gmail", () => {
    renderList();
    expect(screen.queryByRole("checkbox", { name: "Select Thread c" })).toBeNull();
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
    renderList({ trashableIds: ["a"], reconnectIds: ["b"] });
    expect(screen.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toHaveAttribute(
      "href",
      "/settings/mailboxes",
    );
    expect(screen.getByRole("button", { name: "Delete selected" })).toHaveAccessibleDescription(
      "Reconnect Gmail to allow deleting",
    );
    const blocked = screen.getByRole("checkbox", { name: "Select Thread b" });
    expect(blocked).toBeDisabled();
    expect(blocked).toHaveAccessibleDescription("Reconnect Gmail to allow deleting");
    expect(screen.getByRole("checkbox", { name: "Select Thread a" })).not.toHaveAttribute(
      "aria-describedby",
    );
  });

  it("stops manual ticking at 50 rows and says why", async () => {
    const ids = Array.from({ length: 52 }, (_, i) => `t${i}`);
    render(
      <TrashToastProvider>
        <ThreadSelection trashableIds={ids} reconnectIds={[]}>
          <ul>
            {ids.map((id) => (
              <li key={id}>
                <RowCheckbox threadId={id} label={`Thread ${id}`} />
              </li>
            ))}
          </ul>
        </ThreadSelection>
      </TrashToastProvider>,
    );
    const box = (id: string) => screen.getByRole("checkbox", { name: `Select Thread ${id}` });
    expect(screen.queryByText("Up to 50 at a time")).toBeNull();
    for (const id of ids.slice(0, 50)) await userEvent.click(box(id));
    expect(screen.getByText("Up to 50 at a time")).toBeVisible();
    expect(box("t50")).toBeDisabled();
    expect(box("t50")).toHaveAccessibleDescription("Up to 50 at a time");
    await userEvent.click(box("t51"));
    expect(box("t51")).not.toBeChecked();
    // Ticked rows stay changeable: unticking one frees a slot.
    expect(box("t0")).toBeEnabled();
    expect(box("t0")).not.toHaveAttribute("aria-describedby");
    await userEvent.click(box("t0"));
    expect(box("t50")).toBeEnabled();
    expect(screen.queryByText("Up to 50 at a time")).toBeNull();
  });

  it("remembers the list the user is on", () => {
    location.pathname = "/other";
    location.search = "tab=social";
    renderList();
    expect(lastListPath()).toBe("/other?tab=social");
  });

  it("follows in-place navigation: remembers the new list and clears the selection", async () => {
    location.pathname = "/other";
    const { rerender } = renderList();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Thread a" }));
    expect(screen.getByRole("checkbox", { name: "Select Thread a" })).toBeChecked();
    location.search = "tab=social";
    rerender(<List />);
    expect(lastListPath()).toBe("/other?tab=social");
    await waitFor(() =>
      expect(screen.getByRole("checkbox", { name: "Select Thread a" })).not.toBeChecked(),
    );
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
  });
});
