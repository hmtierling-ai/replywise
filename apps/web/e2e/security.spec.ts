import { expect, type Page, type Response, test } from "@playwright/test";
import { PASSWORD, signUp } from "./helpers";
import { withSeed } from "./seed";

const scriptSrc = (csp: string) =>
  csp
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("script-src")) ?? "";

const CSP_PATTERN = /Content[- ]Security[- ]Policy/i;

/** Collects CSP violations from the console, uncaught errors and securitypolicyviolation events. */
async function watchCspViolations(page: Page) {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (CSP_PATTERN.test(message.text())) violations.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (CSP_PATTERN.test(error.message)) violations.push(`pageerror: ${error.message}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(
        `Content Security Policy violation: ${event.violatedDirective} ${event.blockedURI}`,
      );
    });
  });
  return violations;
}

/**
 * The response sends a nonce CSP without 'unsafe-inline' scripts, every <script> in the HTML
 * the server sent carries that nonce (scripts added later run through 'strict-dynamic'), and
 * next-themes' inline script ran.
 */
async function expectNoncedPage(page: Page, response: Response | null) {
  expect(response?.ok()).toBe(true);
  const csp = response?.headers()["content-security-policy"] ?? "";
  const directive = scriptSrc(csp);
  const nonce = /'nonce-([A-Za-z0-9+/]+={0,2})'/.exec(directive)?.[1];
  expect(nonce, `nonce in ${csp}`).toBeTruthy();
  expect(directive).toContain("'strict-dynamic'");
  expect(directive).not.toContain("'unsafe-inline'");
  expect(csp).toContain("frame-ancestors 'none'");

  const html = (await response?.text()) ?? "";
  const scripts = html.match(/<script\b[^>]*>/g) ?? [];
  expect(scripts.length).toBeGreaterThan(0);
  const unnonced = scripts.filter((tag) => !tag.includes(` nonce="${nonce}"`));
  expect(unnonced, `scripts without this request's nonce on ${response?.url()}`).toEqual([]);

  // Inline scripts in the live DOM (browsers hide the attribute; the property keeps it).
  const inlineWithoutNonce = await page.evaluate(
    (expected) =>
      [...document.querySelectorAll("script:not([src])")]
        .filter((script) => (script as HTMLScriptElement).nonce !== expected)
        .map((script) => script.outerHTML.slice(0, 120)),
    nonce,
  );
  expect(inlineWithoutNonce).toEqual([]);
  await expect(page.locator("html")).toHaveClass(/\b(light|dark)\b/);
}

test("sign-in, inbox, thread and mailbox settings render and work under a per-request nonce CSP", async ({
  page,
}) => {
  const violations = await watchCspViolations(page);

  const signIn = await page.goto("/sign-in");
  await expectNoncedPage(page, signIn);
  const again = await page.request.get("/sign-in");
  expect(scriptSrc(again.headers()["content-security-policy"] ?? "")).not.toBe(
    scriptSrc(signIn?.headers()["content-security-policy"] ?? ""),
  );

  // signUp needs the hydrated form, so this proves Next's scripts ran with the nonce.
  const email = await signUp(page);
  const threadId = await withSeed(async (seed) => {
    await seed.aiKey(email);
    const box = await seed.mailbox(email, { lastSyncedAt: new Date() });
    return seed.thread(box, {
      subject: "Contract to sign",
      snippet: "Please sign by Friday",
      text: "Hi, please sign the contract by Friday.",
    });
  });

  await expectNoncedPage(page, await page.goto("/inbox"));
  await page.getByRole("link", { name: /Contract to sign/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?open=${threadId}$`));

  await expectNoncedPage(page, await page.goto(`/thread/${threadId}`));
  await expect(page.getByRole("heading", { name: "Contract to sign" })).toBeVisible();
  const summary = page.getByRole("region", { name: "Thread summary" });
  await summary.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(summary.getByRole("status").filter({ hasText: "Summarizing" })).toBeVisible();

  await expectNoncedPage(page, await page.goto("/settings/mailboxes"));
  await page.getByRole("button", { name: /^Disconnect / }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // Sign out and back in through the nonced sign-in form.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.reload();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByRole("link", { name: /Contract to sign/ })).toBeVisible();

  expect(violations).toEqual([]);
});

test("dotted paths go through the proxy and carry the nonce CSP", async ({ request }) => {
  const response = await request.get("/foo.php", { maxRedirects: 0 });
  expect(response.headers()["content-security-policy"]).toMatch(/'nonce-[A-Za-z0-9+/]+={0,2}'/);
});

test("API responses carry a CSP that allows nothing", async ({ request }) => {
  const response = await request.get("/api/auth/get-session");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
});
