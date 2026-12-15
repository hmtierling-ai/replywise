import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PatternsShowcase } from "./showcase";

describe("PatternsShowcase rendered in both theme columns", () => {
  it("has no duplicate ids and labels each input within its column", () => {
    const { container } = render(
      <>
        {[1, 2].map((n) => (
          <section key={n} aria-label={`column ${n}`}>
            <PatternsShowcase />
          </section>
        ))}
      </>,
    );
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const n of [1, 2]) {
      const column = within(container.querySelector(`[aria-label="column ${n}"]`) as HTMLElement);
      const withHelp = column.getByLabelText("With help");
      expect(withHelp).toHaveAccessibleDescription("Helper text under the field.");
      expect(column.getByLabelText("With error")).toHaveAccessibleDescription(
        "Something is wrong.",
      );
    }
  });
});
