import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";
import { withSeed } from "./seed";

async function seedTwo(page: import("@playwright/test").Page) {
  const email = await signUp(page);
  return withSeed(async (seed) => {
    const box = await seed.mailbox(email, { lastSyncedAt: new Date() });
    const a = await seed.thread(box, {
      subject: "Alpha thread",
      snippet: "a",
      text: "Alpha body",
      at: new Date(Date.now() - 60_000),
    });
    const b = await seed.thread(box, {
      subject: "Beta thread",
      snippet: "b",
      text: "Beta body",
      at: new Date(Date.now() - 120_000),
    });
    return { a, b };
  });
}

test("the reading pane switches threads and survives a reload", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  const { a, b } = await seedTwo(page);
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  const pane = page.getByRole("region", { name: "Reading pane" });

  await threads.getByRole("link", { name: /Alpha thread/ }).click();
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await threads.getByRole("link", { name: /Beta thread/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${b}$`));
  await expect(pane.getByRole("heading", { name: "Beta thread" })).toBeVisible();
  await expect(threads).toBeVisible();

  await page.reload();
  await expect(pane.getByRole("heading", { name: "Beta thread" })).toBeVisible();
  await page.goto(`/inbox?open=${a}`);
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await page.goto("/inbox?open=00000000-0000-4000-8000-000000000000");
  await expect(pane.getByRole("heading", { name: "This email could not be found" })).toBeVisible();
  await expect(threads.getByRole("link", { name: /Alpha thread/ })).toBeVisible();
});

test("on a phone the pane replaces the list and Back returns to it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile layout");
  await seedTwo(page);
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  await threads.getByRole("link", { name: /Alpha thread/ }).click();
  const pane = page.getByRole("region", { name: "Reading pane" });
  await expect(pane.getByRole("heading", { name: "Alpha thread" })).toBeVisible();
  await expect(threads).toBeHidden();
  await pane.getByRole("link", { name: "← Back" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(threads.getByRole("link", { name: /Alpha thread/ })).toBeVisible();
});
