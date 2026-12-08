// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { switchPrioritization, redirect } = vi.hoisted(() => ({
  switchPrioritization: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/ai", () => ({ getAiProvider: vi.fn() }));
vi.mock("@/lib/ai-settings", () => ({ saveAnthropicKey: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ getEncryptor: vi.fn() }));
vi.mock("@/lib/mailbox", () => ({ requestContext: () => ({ ip: null, userAgent: null }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@replywise/db", () => ({
  deleteAiCredential: vi.fn(),
  insertAuditLog: vi.fn(),
  saveAiCredential: vi.fn(),
  setClassificationModel: vi.fn(),
  setWritingPreferences: vi.fn(),
  switchPrioritization,
}));

import { setPrioritizationAction } from "./actions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  switchPrioritization.mockResolvedValue(0);
});

describe("setPrioritizationAction", () => {
  it("switches to rules and says the inbox was re-sorted", async () => {
    switchPrioritization.mockResolvedValue(12);
    await expect(setPrioritizationAction(form({ prioritization: "rules" }))).rejects.toThrow(
      "NEXT_REDIRECT /settings/ai?saved=priority_rules",
    );
    expect(switchPrioritization).toHaveBeenCalledWith({}, "user-1", "rules");
  });

  it("switches to ai", async () => {
    await expect(setPrioritizationAction(form({ prioritization: "ai" }))).rejects.toThrow(
      "NEXT_REDIRECT /settings/ai?saved=priority_ai",
    );
    expect(switchPrioritization).toHaveBeenCalledWith({}, "user-1", "ai");
  });

  it("switches to off", async () => {
    await expect(setPrioritizationAction(form({ prioritization: "off" }))).rejects.toThrow(
      "NEXT_REDIRECT /settings/ai?saved=priority_off",
    );
    expect(switchPrioritization).toHaveBeenCalledWith({}, "user-1", "off");
  });

  it("rejects anything else without saving", async () => {
    for (const value of ["", "AI", "both", "none"]) {
      await expect(setPrioritizationAction(form({ prioritization: value }))).rejects.toThrow(
        "NEXT_REDIRECT /settings/ai?error=invalid_priority",
      );
    }
    expect(switchPrioritization).not.toHaveBeenCalled();
  });
});
