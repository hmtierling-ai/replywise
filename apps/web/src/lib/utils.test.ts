import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("treats text styles as font sizes, not colors", () => {
    expect(cn("text-meta", "text-muted-foreground")).toBe("text-meta text-muted-foreground");
    expect(cn("text-body text-danger")).toBe("text-body text-danger");
  });
  it("lets a later text style or raw size win", () => {
    expect(cn("text-label", "text-title")).toBe("text-title");
    expect(cn("text-sm", "text-meta")).toBe("text-meta");
  });
  it("still merges ordinary conflicts", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("bg-hover", "bg-surface")).toBe("bg-surface");
  });
});
