import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrashToastProvider, UNDO_MS, useTrashToast } from "./trash-toast";

const { untrashThreadsAction, refresh } = vi.hoisted(() => ({
  untrashThreadsAction: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/(app)/thread/trash-actions", () => ({
  trashThreadsAction: vi.fn(),
  untrashThreadsAction,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

function Trigger({ trashed }: { trashed: string[] }) {
  const { showTrashResult } = useTrashToast();
  return (
    <button type="button" onClick={() => showTrashResult({ trashed, failed: [] })}>
      go
    </button>
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("TrashToastProvider", () => {
  it("shows the result with Undo for 10 seconds", () => {
    vi.useFakeTimers();
    render(
      <TrashToastProvider>
        <Trigger trashed={["a", "b"]} />
      </TrashToastProvider>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 conversations moved to Trash");
    act(() => vi.advanceTimersByTime(UNDO_MS - 1));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Undo untrashes the same ids, says so and refreshes the page", async () => {
    untrashThreadsAction.mockResolvedValue({ restored: ["a"], failed: [] });
    render(
      <TrashToastProvider>
        <Trigger trashed={["a"]} />
      </TrashToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(untrashThreadsAction).toHaveBeenCalledWith({ threadIds: ["a"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Restored from Trash"),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps Undo for the threads Gmail could not restore yet, and retries only those", async () => {
    untrashThreadsAction.mockResolvedValueOnce({
      restored: ["a"],
      failed: [
        { id: "b", code: "gmail_error" },
        { id: "c", code: "rate_limited" },
        { id: "d", code: "needs_reauth" },
        { id: "e", code: "not_allowed" },
      ],
    });
    render(
      <TrashToastProvider>
        <Trigger trashed={["a", "b", "c", "d", "e"]} />
      </TrashToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Not restored"));
    expect(refresh).toHaveBeenCalled();

    untrashThreadsAction.mockResolvedValueOnce({ restored: ["b", "c", "d"], failed: [] });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(untrashThreadsAction).toHaveBeenLastCalledWith({ threadIds: ["b", "c", "d"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("3 conversations restored"),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("announces through a live region that is mounted before any toast", () => {
    const { container } = render(
      <TrashToastProvider>
        <Trigger trashed={["a"]} />
      </TrashToastProvider>,
    );
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live).toHaveAttribute("aria-atomic", "true");
    expect(live).not.toHaveAttribute("role");
    expect(live).toHaveTextContent(/^$/);
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(container.querySelector('[aria-live="polite"]')).toBe(live);
    expect(live).toHaveTextContent("Moved to Trash");
    // The visible toast stays findable by role but does not announce a second time.
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "off");
  });

  it("offers no Undo when nothing moved", () => {
    render(
      <TrashToastProvider>
        <Trigger trashed={[]} />
      </TrashToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.getByRole("status")).toHaveTextContent("Nothing moved to Trash");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});
