import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

test("the design-system page shows foundations, components and patterns", async ({ page }) => {
  await signUp(page, { name: "Design Viewer" });
  await page.goto("/design-system");
  await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible();
  for (const name of ["Foundations", "Components", "Patterns"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Dark theme" }).first()).toBeVisible();
});

test("settings links to the design-system page", async ({ page }) => {
  await signUp(page, { name: "Settings Viewer" });
  await page.goto("/settings");
  await page.getByRole("link", { name: "Design system" }).click();
  await expect(page).toHaveURL(/\/design-system$/);
});
