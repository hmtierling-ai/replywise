import { describe, expect, it } from "vitest";
import { signupOptions } from "./signup-options";

describe("signupOptions", () => {
  it("leaves sign-up enabled when allowed", () => {
    expect(signupOptions(true)).toEqual({ disableSignUp: false });
  });
  it("disables sign-up when closed", () => {
    expect(signupOptions(false)).toEqual({ disableSignUp: true });
  });
});
