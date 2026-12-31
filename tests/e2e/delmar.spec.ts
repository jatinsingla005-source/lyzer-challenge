import { become, button, expect, expectAccessible, more, openFile, PATIENTLY, tab, test, yourPart } from "../support/browser";

test("Delmar goes from an email to a recorded decision, and the record shows every step", async ({ page }) => {
  test.setTimeout(90_000);
  await become(page, "assistant");
  await openFile(page, "Delmar Print Works Inc", "Needs information");
  await expect(yourPart(page).getByText("Year built is missing for Akron.")).toBeVisible();
  await expect(page.getByText("On hold", { exact: true })).toBeVisible();
  await expect(page.getByText("Every check passed.")).toHaveCount(0);
  await expect(page.getByLabel("Message")).toHaveValue(/year.*built/i);
  await expectAccessible(page);

  await button(page, "Send email").click();
  await expect(button(page, "Simulate broker reply")).toBeVisible();
  await expectAccessible(page);
  await button(page, "Simulate broker reply").click();
  await expect(button(page, "Send to underwriter")).toBeVisible(PATIENTLY);

  await tab(page, "Papers").click();
  await expect(page.getByText("Victor Delmar", { exact: true })).toBeVisible();
  await more(page, "Location 2, Akron").click();
  const built = page.locator("dl > div").filter({ hasText: "1994" });
  await built.getByRole("button", { name: /email/i }).click();
  const panel = page.getByRole("dialog");
  await expect(panel.locator("mark")).toContainText("1994");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  await button(page, "Send to underwriter").click();
  await expect(button(page, "Send to underwriter")).toHaveCount(0);
  const file = page.url();

  await become(page, "underwriter");
  await page.getByRole("link", { name: "Delmar Print Works Inc" }).click();
  await expect(page).toHaveURL(file);
  await expectAccessible(page);
  await button(page, "The second check disagreed on 1 point").click();
  await expect(page.getByRole("dialog")).toContainText("The application says more than this.");
  await page.keyboard.press("Escape");
  await tab(page, "Past cases").click();
  await expect(page.getByText("How it differs:").first()).toBeVisible();
  await expect(button(page, "Record decision")).toHaveCount(0);
  await button(page, "Quote").click();
  await page.getByRole("textbox", { name: /^Reason/ }).fill("Sprinklers throughout and one small claim.");
  await page.getByRole("textbox", { name: /^Conditions/ }).fill("A roof inspection at Akron within 60 days.");
  await button(page, "Record decision").click();
  await expect(page.getByText("Acknowledge each serious concern first.")).toBeVisible();
  await expect(button(page, "I've read this")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("You acknowledged this")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Reason/ })).toHaveValue(/Sprinklers throughout/);
  await button(page, "Record decision").click();

  await expect(page.getByText("Reply not sent")).toBeVisible();
  const letter = page.getByLabel("Message");
  await expect(letter).toHaveValue(/roof inspection at Akron/);
  await expect(letter).not.toHaveValue(/one small claim/);
  await button(page, "Send email").click();
  await expect(page.getByText("The broker has been told")).toBeVisible();

  await tab(page, "History").click();
  await more(page, "The record").click();
  const record = page.locator("details").filter({ has: more(page, "The record") }).getByRole("listitem");
  const steps = await record.locator("p:first-child").allTextContents();
  const inOrder = [/arrived|received/i, /prepared/i, /email|broker/i, /repl/i, /prepared/i, /underwriter/i, /quote/i, /email|broker/i];
  let at = 0;
  for (const step of steps) if (inOrder[at]?.test(step)) at += 1;
  expect(at, steps.join(" / ")).toBe(inOrder.length);
  await expect(record.filter({ hasText: "Decided to quote" })).toContainText("Conditions: A roof inspection at Akron within 60 days.");
  await expect(record.filter({ hasText: "Recommended quoting" })).toContainText("Analyst (AI agent)");
  await expectAccessible(page);

  await become(page, "operations_head");
  await page.goto(file);
  await expect(page.getByRole("main")).not.toContainText("$18,400,000");
  await expectAccessible(page);
});

test("a file someone may not open says so, and gives nothing away", async ({ page, consoleErrors }) => {
  // Someone who starts as the underwriter gets a full desk first, which has its own test.
  await become(page, "assistant");
  await become(page, "underwriter");
  await page.goto("/submissions/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You can't open this file");
  await expectAccessible(page);
  consoleErrors.splice(0);
});

test("an upload with nothing filled in says what is missing", async ({ page, consoleErrors }) => {
  await become(page, "assistant");
  await page.getByRole("link", { name: "New submission" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New submission");
  await expect(page.getByText("Use invented data only. Documents are sent to Claude to be read.")).toBeVisible();
  await expectAccessible(page);
  await button(page, "Upload").click();
  await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  consoleErrors.splice(0);
});
