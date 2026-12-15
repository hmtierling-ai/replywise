import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadThreadViewProps } = vi.hoisted(() => ({ loadThreadViewProps: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/thread-view-data", () => ({ loadThreadViewProps }));
vi.mock("@/components/thread/thread-view", () => ({
  ThreadView: (props: { variant?: string; nextThreadId?: string | null }) => (
    <div data-testid="thread-view">
      {props.variant}:{String(props.nextThreadId)}
    </div>
  ),
}));

import { EmptyPane, ThreadPane } from "./thread-pane";

beforeEach(() => vi.clearAllMocks());

describe("ThreadPane", () => {
  it("shows a not-found message inside the pane for an unknown thread", async () => {
    loadThreadViewProps.mockResolvedValue(null);
    render(await ThreadPane({ threadId: "nope", nextId: null }));
    expect(screen.getByRole("heading", { name: "This email could not be found" })).toBeVisible();
    expect(loadThreadViewProps).toHaveBeenCalledWith("user-1", "nope");
  });

  it("renders the thread in the pane variant with the next thread id", async () => {
    loadThreadViewProps.mockResolvedValue({});
    render(await ThreadPane({ threadId: "t1", nextId: "t2" }));
    expect(screen.getByTestId("thread-view")).toHaveTextContent("pane:t2");
  });
});

describe("EmptyPane", () => {
  it("asks the user to pick an email", () => {
    render(<EmptyPane />);
    expect(screen.getByText("Select an email to read")).toBeVisible();
  });
});
