import { become, button, expect, expectAccessible, more, openFile, tab, test, yourPart } from "../support/browser";

test("Delmar goes from an email to a recorded decision on the saved answers of the real agents", async ({ page }) => {
  test.setTimeout(150_000);
  await become(page, "assistant");
  await openFile(page, "Delmar Print Works Inc", "Needs information");
  await expect(yourPart(page).getByText("Year built is missing for Akron.")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/year.*built/i);
  await button(page, "Send email").click();
  await button(page, "Simulate broker reply").click();
  // The answers are saved, so this takes seconds. A longer wait means the agents are running for real.
  await expect(button(page, "Send to underwriter")).toBeVisible({ timeout: 20_000 });

  await tab(page, "Papers").click();
  await more(page, "Location 2, Akron").click();
  await page.locator("dl > div").filter({ hasText: "1994" }).getByRole("button", { name: /email/i }).click();
  await expect(page.getByRole("dialog").locator("mark")).toContainText("1994");
  await page.keyboard.press("Escape");
  await button(page, "Send to underwriter").click();
  await expect(button(page, "Send to underwriter")).toHaveCount(0);

  await become(page, "underwriter");
  await page.getByRole("link", { name: "Delmar Print Works Inc" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Delmar Print Works Inc");
  await expect(page.getByText("Not double-checked")).toHaveCount(0);
  for (const choice of ["Quote", "Refer", "Decline"]) await expect(button(page, choice)).toBeEnabled();
  await expectAccessible(page);
  await button(page, "Add a note or condition").click();
  await page.getByRole("textbox", { name: /^Note/ }).fill("Sprinklers throughout and one small claim.");
  await page.getByRole("textbox", { name: /^Conditions/ }).fill("Confirm the press room pipe has been repaired.");
  await button(page, "Done").click();
  await button(page, "Quote").click();

  await expect(page.getByText("Reply not sent")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/press room pipe/);
  await expect(page.getByLabel("Message")).not.toHaveValue(/one small claim/);
  await button(page, "Send email").click();
  await expect(page.getByText("The broker has been told")).toBeVisible();
  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText("Decided to quote")).toBeVisible();
});
