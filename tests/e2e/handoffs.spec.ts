import type { Page } from "@playwright/test";
import { become, button, expect, expectAccessible, mainMenu, more, openFile, PATIENTLY, signedInAs, tab, test, yourPart } from "../support/browser";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const waiting = (page: Page, name: string) => page.getByRole("region", { name: "Start here" }).getByRole("listitem").filter({ hasText: name });

test("someone who starts as the underwriter gets a full desk, and can decide from it", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/underwriter");
  await expect(heading(page)).toHaveText("Decide reports");
  await expectAccessible(page);
  await button(page, "Continue as Underwriter").click();
  await expect(heading(page)).toHaveText("Home");
  // Nothing to press: Maya's finished samples come by themselves on a first visit.
  await expect(waiting(page, "Kessler Machine Shop")).toBeVisible({ timeout: 60_000 });
  await signedInAs(page, "underwriter");
  await expect(waiting(page, "Kessler Machine Shop")).toContainText("New");
  await expect(page.getByRole("listitem").filter({ hasText: "To decide" })).toContainText("5");
  await expect(page.getByRole("listitem").filter({ hasText: "Usual time to reply" })).toContainText("No replies yet");
  await expectAccessible(page);

  // The menu counts the same five, and leads to them by what the agent recommends.
  await mainMenu(page).getByRole("link", { name: "Approvals 5 waiting" }).click();
  await expect(heading(page)).toHaveText("Approvals");
  await expect(page.getByRole("region", { name: "Reports to decide" }).getByRole("heading", { level: 3 })).toHaveText([/^Quote/, /^Refer/, /^Decline/]);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Kessler Machine Shop" }).click();
  await expect(heading(page)).toHaveText("Kessler Machine Shop Inc");
  for (const choice of ["Quote", "Refer", "Decline"]) {
    await expect(button(page, choice)).toHaveAttribute("aria-pressed", "false");
  }
  // The record says who sent it, as it would for any other file.
  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText("Sent the file to an underwriter")).toBeVisible();
  await expect(async () => {
    await page.goto("/");
    await expect(waiting(page, "Kessler Machine Shop")).not.toContainText("New", { timeout: 1_000 });
  }).toPass(PATIENTLY);
});

test("S31 a question goes from the underwriter to the broker and the answer comes back", async ({ page }) => {
  test.setTimeout(150_000);
  await become(page, "assistant");
  await openFile(page, "Lakefront", "Ready to send").catch(async () => expect(heading(page)).toContainText("Lakefront"));
  await button(page, "Send to underwriter").first().click();
  await expect(yourPart(page)).toContainText("Daniel Reyes is deciding this.");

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
  await expect(heading(page)).toHaveText("Prepare reports");
  await button(page, "Continue as Assistant").click();
  await expect(heading(page)).toHaveText("Home");
  await page.goto("/assistant");
  await expect(heading(page)).toHaveText("Home");
  await page.goto("/underwriter");
  await expect(heading(page)).toHaveText("Decide reports");
  await expect(page.getByRole("link", { name: "Back to your own work" })).toBeVisible();
});
