import { describe, expect, it } from "vitest";
import { fieldsToFillText, fillBeforeSendingText } from "./placeholder-messages";

describe("placeholder messages", () => {
  it("counts fields with the right plural", () => {
    expect(fieldsToFillText(["[date]"])).toBe("1 field to fill in: [date]");
    expect(fieldsToFillText(["[date]", "[client name]"])).toBe(
      "2 fields to fill in: [date], [client name]",
    );
  });
  it("lists every field left before sending", () => {
    expect(fillBeforeSendingText(["[date]", "[name]"])).toBe(
      "Fill in [date], [name] before sending",
    );
  });
});
