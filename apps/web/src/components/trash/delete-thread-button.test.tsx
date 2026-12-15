import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadingPaneProvider, useReportSelection } from "@/components/inbox/reading-pane-context";
import { DeleteThreadButton } from "./delete-thread-button";
import { TrashToastProvider } from "./trash-toast";

const THREAD = "11111111-1111-4111-8111-111111111111";
const { trashThreadsAction, push, replace, nav } = vi.hoisted(() => ({
  trashThreadsAction: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  nav: { pathname: "/inbox", search: "" },
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction,
  untrashThreadsAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

function CheckedRows({ count }: { count: number }) {
  useReportSelection(count);
  return null;
}

function renderButton(canTrash: boolean) {
  render(
    <TrashToastProvider>
      <DeleteThreadButton threadId={THREAD} canTrash={canTrash} />
    </TrashToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.pathname = "/inbox";
  nav.search = "";
  window.sessionStorage.clear();
});

describe("DeleteThreadButton", () => {
  it("moves the thread to Trash and returns to the list the user came from", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    window.sessionStorage.setItem("rw:last-list", "/other");
    renderButton(true);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: [THREAD] });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/other"));
    expect(screen.getByRole("status")).toHaveTextContent("Moved to Trash");
  });

  it("deletes with #", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    renderButton(true);
    await userEvent.keyboard("#");
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: [THREAD] });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/inbox"));
  });

  it("stays on the thread and explains a refusal", async () => {
    trashThreadsAction.mockResolvedValue({
      trashed: [],
      failed: [{ id: THREAD, code: "send_in_progress" }],
    });
    renderButton(true);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cancel the scheduled send first");
    expect(push).not.toHaveBeenCalled();
  });

  it("is disabled with a reconnect link when the mailbox lacks gmail.modify", async () => {
    renderButton(false);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toHaveAccessibleDescription(
      "Reconnect Gmail to allow deleting",
    );
    expect(screen.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toHaveAttribute(
      "href",
      "/settings/mailboxes",
    );
    await userEvent.keyboard("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
  });

  it("in the pane, opens the next thread after Delete and keeps other parameters", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    nav.pathname = "/search";
    nav.search = `q=bill&open=${THREAD}`;
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: "next-id" }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/search?q=bill&open=next-id"));
    expect(push).not.toHaveBeenCalled();
  });

  it("in the pane, closes the pane when there is no next thread", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    nav.search = `open=${THREAD}`;
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: null }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/inbox"));
    expect(push).not.toHaveBeenCalled();
  });

  it("deletes with # in the pane when no rows are checked", async () => {
    trashThreadsAction.mockResolvedValue({ trashed: [THREAD], failed: [] });
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <CheckedRows count={0} />
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: null }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.keyboard("#");
    expect(trashThreadsAction).toHaveBeenCalledWith({ threadIds: [THREAD] });
  });

  it("leaves # to the list while rows are checked", async () => {
    render(
      <TrashToastProvider>
        <ReadingPaneProvider>
          <CheckedRows count={2} />
          <DeleteThreadButton threadId={THREAD} canTrash pane={{ nextId: null }} />
        </ReadingPaneProvider>
      </TrashToastProvider>,
    );
    await userEvent.keyboard("#");
    expect(trashThreadsAction).not.toHaveBeenCalled();
  });
});
