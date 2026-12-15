import { describe, expect, it } from "vitest";
import { openHref, parseOpenParam, pickNeighbor } from "./reading-pane";

describe("parseOpenParam", () => {
  it("accepts a single non-empty string up to 64 characters", () => {
    expect(parseOpenParam("abc")).toBe("abc");
    expect(parseOpenParam("x".repeat(64))).toBe("x".repeat(64));
  });
  it("rejects missing, empty, repeated and oversized values", () => {
    expect(parseOpenParam(undefined)).toBeNull();
    expect(parseOpenParam("")).toBeNull();
    expect(parseOpenParam(["a", "b"])).toBeNull();
    expect(parseOpenParam("x".repeat(65))).toBeNull();
  });
});

describe("openHref", () => {
  it("sets open and keeps the other parameters", () => {
    expect(openHref("/search", "q=invoice", "t1")).toBe("/search?q=invoice&open=t1");
    expect(openHref("/other", "tab=social&open=t0", "t1")).toBe("/other?tab=social&open=t1");
  });
  it("drops open when no thread is given", () => {
    expect(openHref("/inbox", "open=t1", null)).toBe("/inbox");
    expect(openHref("/search", "q=a&open=t1", null)).toBe("/search?q=a");
  });
});

describe("pickNeighbor", () => {
  const ids = ["a", "b", "c"];
  it("prefers the next row, then the previous one", () => {
    expect(pickNeighbor(ids, "a")).toBe("b");
    expect(pickNeighbor(ids, "b")).toBe("c");
    expect(pickNeighbor(ids, "c")).toBe("b");
  });
  it("returns null for the only row or a thread not in the list", () => {
    expect(pickNeighbor(["a"], "a")).toBeNull();
    expect(pickNeighbor(ids, "zzz")).toBeNull();
  });
});
