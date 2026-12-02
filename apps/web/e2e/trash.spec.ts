import { expect, test } from "@playwright/test";
import { FAKE_GMAIL_PORT, startFakeGmail } from "./fake-gmail";
import { signUp } from "./helpers";
import { withSeed } from "./seed";

let fake: Awaited<ReturnType<typeof startFakeGmail>>;

test.beforeAll(async () => {
  fake = await startFakeGmail(FAKE_GMAIL_PORT, []);
});
test.afterAll(async () => fake.close());
test.beforeEach(() => {
  fake.trashed.length = 0;
  fake.untrashed.length = 0;
});

test("Delete in the thread view moves it to Trash, returns to the list and Undo brings it back", async ({
  page,
}) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    await seed.thread(box, { subject: "Old newsletter", snippet: "Read me", text: "Hello" });
  });
  await page.goto("/inbox");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: /Old newsletter/ }).click();
  await expect(page.getByRole("heading", { name: "Old newsletter" })).toBeVisible();

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  const toast = page.getByRole("status").filter({ hasText: "Moved to Trash" });
  await expect(toast).toBeVisible();
  await expect(main.getByRole("link", { name: /Old newsletter/ })).toHaveCount(0);
  expect(fake.trashed).toHaveLength(1);

  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restored from Trash" })).toBeVisible();
  await expect(main.getByRole("link", { name: /Old newsletter/ })).toBeVisible();
  expect(fake.untrashed).toEqual(fake.trashed);
});

test("Delete selected in Other moves several conversations at once", async ({ page }) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    for (const subject of ["Weekly sale", "Flash deal"]) {
      await seed.thread(box, {
        subject,
        snippet: "Offer",
        labels: ["CATEGORY_PROMOTIONS", "INBOX"],
      });
    }
  });
  await page.goto("/other");
  const main = page.getByRole("main");
  await expect(main.getByText("Weekly sale")).toBeVisible();
  await main.getByRole("checkbox", { name: "Select all on this page" }).check();
  await main.getByRole("button", { name: "Delete selected" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "2 conversations moved to Trash" }),
  ).toBeVisible();
  await expect(main.getByText("Weekly sale")).toHaveCount(0);
  await expect(main.getByText("Flash deal")).toHaveCount(0);
  expect(fake.trashed).toHaveLength(2);
});

test("a Gmail mailbox without gmail.modify explains how to allow deleting", async ({ page }) => {
  const email = await signUp(page);
  const threadId = await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email, {
      grantedScopes: [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
      ],
    });
    return seed.thread(box, { subject: "Contract", snippet: "Sign please", text: "Hi" });
  });

  await page.goto(`/thread/${threadId}`);
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Reconnect Gmail to allow deleting" }),
  ).toHaveAttribute("href", "/settings/mailboxes");

  await page.goto("/inbox");
  await expect(page.getByRole("checkbox", { name: "Select Contract" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Reconnect Gmail to allow deleting" })).toBeVisible();

  await page.goto("/settings/mailboxes");
  await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();
  expect(fake.trashed).toEqual([]);
});
