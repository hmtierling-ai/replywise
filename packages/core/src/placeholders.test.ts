import { describe, expect, it } from "vitest";
import { findPlaceholders, splitPlaceholders } from "./placeholders";

describe("findPlaceholders", () => {
  it("finds one placeholder", () => {
    expect(findPlaceholders("We reply until [date].")).toEqual(["[date]"]);
  });
  it("finds several, unique, in order of first appearance", () => {
    expect(findPlaceholders("[name], see [date]. Again [name].")).toEqual(["[name]", "[date]"]);
  });
  it("ignores empty, blank, too long and multi-line brackets", () => {
    expect(findPlaceholders("[] [ ] [\t]")).toEqual([]);
    expect(findPlaceholders(`[${"x".repeat(41)}]`)).toEqual([]);
    expect(findPlaceholders(`[${"x".repeat(40)}]`)).toEqual([`[${"x".repeat(40)}]`]);
    expect(findPlaceholders("[da\nte]")).toEqual([]);
  });
  it("takes the innermost bracket pair when nested", () => {
    expect(findPlaceholders("[[date]]")).toEqual(["[date]"]);
  });
  it("returns nothing for text without brackets", () => {
    expect(findPlaceholders("Thanks, see you Friday.")).toEqual([]);
  });
});

describe("splitPlaceholders", () => {
  it("splits text into plain and placeholder parts that rebuild the text", () => {
    const text = "Until [date], [name].";
    const parts = splitPlaceholders(text);
    expect(parts).toEqual([
      { text: "Until ", placeholder: false, start: 0 },
      { text: "[date]", placeholder: true, start: 6 },
      { text: ", ", placeholder: false, start: 12 },
      { text: "[name]", placeholder: true, start: 14 },
      { text: ".", placeholder: false, start: 20 },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });
  it("keeps blank brackets as plain text", () => {
    expect(splitPlaceholders("a [ ] b")).toEqual([
      { text: "a [ ] b", placeholder: false, start: 0 },
    ]);
  });
  it("returns no parts for empty text", () => {
    expect(splitPlaceholders("")).toEqual([]);
  });
});
