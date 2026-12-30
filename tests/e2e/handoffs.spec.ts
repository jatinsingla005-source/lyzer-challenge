import type { Page } from "@playwright/test";
import { become, button, expect, expectAccessible, more, openFile, PATIENTLY, test } from "../support/browser";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

test("someone who starts as the underwriter gets a full desk, and can decide from it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/underwriter");
  await expect(heading(page)).toHaveText("Decide submissions");
  await expectAccessible(page);
  await button(page, "Continue as Underwriter").click();
  await expect(heading(page)).toHaveText("Decisions");
  await button(page, "Send Maya's finished samples").click();

  await expect(row(page, "Kessler Machine Shop")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("banner")).toContainText("Daniel Reyes");
  await expect(row(page, "Kessler Machine Shop")).toContainText("New");
  await expect(page.getByRole("columnheader", { name: "What stands out" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Agent recommends" })).toBeVisible();
  await expect(page.getByRole("definition").first()).toHaveText("5");
  await expectAccessible(page);

  await page.getByRole("link", { name: "Kessler Machine Shop" }).click();
  await expect(heading(page)).toHaveText("Kessler Machine Shop Inc");
  for (const choice of ["Quote", "Decline", "Refer to a senior underwriter"]) {
    await expect(page.getByRole("radio", { name: choice, exact: true })).not.toBeChecked();
  }
  // The record says who sent it, as it would for any other file.
  await more(page, "The record").click();
  await expect(page.getByText("Sent the file to an underwriter")).toBeVisible();
  await expect(async () => {
    await page.goto("/");
    await expect(row(page, "Kessler Machine Shop")).not.toContainText("New", { timeout: 1_000 });
  }).toPass(PATIENTLY);
});

test("S31 a question goes from the underwriter to the broker and the answer comes back", async ({ page }) => {
  test.setTimeout(150_000);
  await become(page, "assistant");
  await openFile(page, "Lakefront", "Ready to send").catch(async () => expect(heading(page)).toContainText("Lakefront"));
  await button(page, "Send to underwriter").first().click();
  await expect(page.getByRole("heading", { name: "With Daniel Reyes" })).toBeVisible();

  // The next step is Daniel's, and the page stays on this file.
  await button(page, "Continue as Daniel Reyes").click();
  await button(page, "Ask for more information").click();
  await page.getByLabel("What do you need to know?").fill("When was the roof last inspected?");
  await button(page, "Send back").click();
  await button(page, "Continue as Maya Brooks").click();

  await expect(page.getByRole("heading", { name: "Daniel Reyes needs more before deciding" })).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/When was the roof last inspected\?/);
  await expectAccessible(page);
  await button(page, "Send email").click();
  await expect(page.getByRole("heading", { name: "Waiting for the broker" })).toBeVisible();
  await expect(page.getByRole("link", { name: "upload it as a reply" })).toBeVisible();
});

test("the assistant's own way in leads to their work, and skips the choice once they're signed in", async ({ page }) => {
  await page.goto("/assistant");
  await expect(heading(page)).toHaveText("Prepare submissions");
  await button(page, "Continue as Assistant").click();
  await expect(heading(page)).toHaveText("Submissions");
  await page.goto("/assistant");
  await expect(heading(page)).toHaveText("Submissions");
  await page.goto("/underwriter");
  await expect(heading(page)).toHaveText("Decide submissions");
  await expect(page.getByRole("link", { name: "Back to your own work" })).toBeVisible();
});
