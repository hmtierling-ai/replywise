import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TEXTAREA_BOX, Textarea } from "./textarea";

describe("Textarea", () => {
  it("uses the shared box metrics", () => {
    render(<Textarea aria-label="Body" />);
    for (const cls of TEXTAREA_BOX.split(" ")) {
      expect(screen.getByRole("textbox", { name: "Body" }).className).toContain(cls);
    }
  });
});
