import { describe, expect, it } from "vitest";
import { errorFields } from "./log-fields";

describe("errorFields", () => {
  it("keeps the class name and SQLSTATE, never the message", () => {
    const error = new Error("insert into x values ('ada@example.com', 'ya29.token')", {
      cause: { code: "23505" },
    });
    error.name = "DrizzleQueryError";
    expect(errorFields(error)).toEqual({ name: "DrizzleQueryError", code: "23505" });
    expect(errorFields(new Error("secret"))).toEqual({ name: "Error" });
    expect(errorFields("secret text")).toEqual({ name: "string" });
  });
});
