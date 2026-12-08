import { describe, expect, it } from "vitest";
import {
  AI_HOURLY_LIMITS,
  AI_LIMIT_WINDOW_MS,
  CLASSIFICATION_MODELS,
  DEFAULT_AI_MODELS,
  estimateCostUsd,
  isClassificationModel,
  REPLY_TONE_META,
  REPLY_TONES,
} from "./ai";

describe("reply tones", () => {
  it("has metadata for every tone", () => {
    for (const tone of REPLY_TONES) {
      expect(REPLY_TONE_META[tone].label).toBeTruthy();
      expect(REPLY_TONE_META[tone].description).toBeTruthy();
    }
    expect(Object.keys(REPLY_TONE_META).sort()).toEqual([...REPLY_TONES].sort());
  });
});

describe("classification models", () => {
  it("offers Opus 5.5 first and Haiku 5.5", () => {
    expect(CLASSIFICATION_MODELS.map((m) => m.id)).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
    expect(isClassificationModel("claude-haiku-5-5")).toBe(true);
    expect(isClassificationModel("gpt-4")).toBe(false);
  });

  it("defaults classification to Haiku 5.5 and generation to Opus 5.5", () => {
    expect(DEFAULT_AI_MODELS).toEqual({
      classification: "claude-haiku-5-5",
      generation: "claude-opus-5-5",
    });
  });

  it("estimates cost from per-million-token prices", () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 0 };
    expect(estimateCostUsd("claude-opus-5-5", usage)).toBeCloseTo(4 + 2, 6);
    expect(estimateCostUsd("claude-haiku-5-5", usage)).toBeCloseTo(0.1 + 0.05, 6);
    expect(estimateCostUsd("unknown-model", usage)).toBeNull();
  });
});

describe("AI limits", () => {
  it("allows 30 summaries, 30 drafts and 300 classifications per user per rolling hour", () => {
    expect(AI_HOURLY_LIMITS).toEqual({ summarize: 30, draft: 30, classify: 300 });
    expect(AI_LIMIT_WINDOW_MS).toBe(60 * 60 * 1000);
  });
});
