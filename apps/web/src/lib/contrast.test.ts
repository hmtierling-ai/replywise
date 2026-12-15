import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

describe("contrastRatio", () => {
  it("is 21 for black on white and symmetric", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
  });
  it("is 1 for identical colors", () => {
    expect(contrastRatio("#F1EEE7", "#f1eee7")).toBeCloseTo(1, 5);
  });
  it("matches a known pair", () => {
    expect(contrastRatio("#232323", "#F1EEE7")).toBeCloseTo(13.56, 1);
  });
});
