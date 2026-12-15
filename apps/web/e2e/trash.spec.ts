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
  fake.modified.length = 0;
});

test("Delete in the thread view moves it to Trash, returns to the list and Undo brings it back", async ({
  page,
}) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    await seed.thread(box, {
      subject: "Old newsletter",
      snippet: "Read me",
      text: "Hello",
      providerThreadId: "gm-old-newsletter",
    });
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
  await expect.poll(() => fake.trashed).toEqual(["gm-old-newsletter"]);

  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restored from Trash" })).toBeVisible();
  await expect(main.getByRole("link", { name: /Old newsletter/ })).toBeVisible();
  await expect.poll(() => fake.untrashed).toEqual(["gm-old-newsletter"]);
  // Gmail's untrash may not restore INBOX: Undo puts the thread back in Gmail's inbox too.
  await expect
    .poll(() => fake.modified)
    .toEqual([{ id: "gm-old-newsletter", addLabelIds: ["INBOX"], removeLabelIds: [] }]);
});

test("Delete selected in Other moves several conversations at once", async ({ page }) => {
  const email = await signUp(page);
  await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    for (const [subject, providerThreadId] of [
      ["Weekly sale", "gm-weekly-sale"],
      ["Flash deal", "gm-flash-deal"],
    ] as const) {
      await seed.thread(box, {
        subject,
        snippet: "Offer",
        providerThreadId,
        labels: ["CATEGORY_PROMOTIONS", "INBOX"],
      });
    }
  });
  await page.goto("/other");
  const main = page.getByRole("main");
  await expect(main.getByText("Weekly sale")).toBeVisible();
  await main.getByRole("checkbox", { name: "Select all on this page" }).check();
  await main.getByRole("button", { name: "Delete selected" }).click();
  const toast = page.getByRole("status").filter({ hasText: "2 conversations moved to Trash" });
  await expect(toast).toBeVisible();
  await expect(main.getByText("Weekly sale")).toHaveCount(0);
  await expect(main.getByText("Flash deal")).toHaveCount(0);
  await expect.poll(() => [...fake.trashed].sort()).toEqual(["gm-flash-deal", "gm-weekly-sale"]);

  // Untrash is not rate limited, so Undo works right after a bulk delete.
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(main.getByText("Weekly sale")).toBeVisible();
  await expect(main.getByText("Flash deal")).toBeVisible();
  await expect.poll(() => [...fake.untrashed].sort()).toEqual(["gm-flash-deal", "gm-weekly-sale"]);
  await expect
    .poll(() =>
      fake.modified
        .filter((m) => m.addLabelIds.includes("INBOX"))
        .map((m) => m.id)
        .sort(),
    )
    .toEqual(["gm-flash-deal", "gm-weekly-sale"]);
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
  await expect(
    page.getByRole("main").getByRole("link", { name: "Reconnect Gmail to allow deleting" }).first(),
  ).toBeVisible();

  await page.goto("/settings/mailboxes");
  await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();

  // The # shortcut does nothing while deleting is not allowed.
  await page.goto(`/thread/${threadId}`);
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  await page.keyboard.press("#");
  await expect(page.getByRole("status").filter({ hasText: "Moved to Trash" })).toHaveCount(0);
  expect(fake.trashed).toEqual([]);
});

test("Delete in the reading pane opens the next thread", async ({ page }) => {
  const email = await signUp(page);
  const ids = await withSeed(async (seed) => {
    const box = await seed.gmailMailbox(email);
    const first = await seed.thread(box, {
      subject: "Pane newest",
      snippet: "one",
      text: "One",
      providerThreadId: "gm-pane-1",
      at: new Date(Date.now() - 60_000),
    });
    const second = await seed.thread(box, {
      subject: "Pane older",
      snippet: "two",
      text: "Two",
      providerThreadId: "gm-pane-2",
      at: new Date(Date.now() - 120_000),
    });
    return { first, second };
  });
  await page.goto("/inbox");
  const threads = page.getByRole("region", { name: "Threads" });
  const pane = page.getByRole("region", { name: "Reading pane" });
  await expect(pane.getByText("Select an email to read")).toBeVisible();

  await threads.getByRole("link", { name: /Pane newest/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${ids.first}$`));
  await expect(pane.getByRole("heading", { name: "Pane newest" })).toBeVisible();
  await expect(threads.getByRole("link", { name: /Pane newest/ })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await pane.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${ids.second}$`));
  await expect(pane.getByRole("heading", { name: "Pane older" })).toBeVisible();
  await expect.poll(() => fake.trashed).toEqual(["gm-pane-1"]);
});
