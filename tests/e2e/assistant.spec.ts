import type { Page } from "@playwright/test";
import { become, button, expect, expectAccessible, mainMenu, more, openFile, PATIENTLY, tab, test, yourPart } from "../support/browser";
import { savedAnswers } from "../support/reader";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test("the assistant's Home counts what's open and lists what to do, and each leads to the report", async ({ page }) => {
  test.setTimeout(90_000);
  await become(page, "assistant");
  const todo = page.getByRole("region", { name: "To do" }).getByRole("listitem");
  await expect(page.getByRole("status").filter({ hasText: "being prepared" })).toHaveCount(0, PATIENTLY);
  await expect(todo).toHaveCount(5);
  await expect(todo.filter({ hasText: "Delmar Print Works Inc" })).toContainText("Year built is missing for Akron.");
  await expectAccessible(page);

  await page.getByRole("link", { name: /^Ready to send/ }).click();
  await expect(heading(page)).toHaveText("Cases");
  await expect(page.getByRole("row").filter({ hasText: "TCI-" })).toHaveCount(5);
  await expect(page.getByRole("row").filter({ hasText: "Delmar" })).toHaveCount(0);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("link", { name: "Delmar Print Works Inc" }).click();
  await expect(heading(page)).toHaveText("Delmar Print Works Inc");

  // Approvals holds only what waits for the assistant's own yes: emails that are written, and reports that are finished.
  await mainMenu(page).getByRole("link", { name: "Approvals 8 waiting" }).click();
  await expect(page.getByRole("region", { name: "Emails to brokers" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Reports for the underwriter" }).getByRole("listitem")).toHaveCount(5);
  await expectAccessible(page);
  await mainMenu(page).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("heading", { name: "No finished reports yet" })).toBeVisible();
  await mainMenu(page).getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Nothing to set yet" })).toBeVisible();
});

test("the assistant asks for a change, reads what the agent did, and sends the new version on", async ({ page }) => {
  test.setTimeout(120_000);
  await become(page, "assistant");
  await openFile(page, "Kessler Machine Shop Inc", "Ready to send");
  const panel = yourPart(page);
  await expect(panel.getByRole("heading", { name: "Recommendation" })).toBeVisible();
  await expect(button(page, "Quote")).toHaveCount(0);
  await expectAccessible(page);

  await button(panel, "Request a change").click();
  await expect(panel.getByRole("alert").filter({ hasText: "Say what to change first." })).toBeVisible();
  await panel.getByLabel("What should the agent change?").fill("Say more about the roof");
  await button(panel, "Request a change").click();
  await expect(panel.getByText("The headline now covers it.")).toBeVisible(PATIENTLY);
  await expect(page.getByText("A plain summary, now with the roof.")).toBeVisible();
  await expect(panel.getByText("Say more about the roof").first()).toBeVisible();
  await expectAccessible(page);
  await tab(page, "History").click();
  await expect(page.getByRole("region", { name: "Changes asked for" })).toContainText("Say more about the roof");

  await button(page, "Send to underwriter").click();
  await expect(panel).toContainText("Daniel Reyes is deciding this.");
  await button(page, "Continue as Daniel Reyes").click();
  await expect(button(page, "Decline")).toBeVisible();
  await expect(page.getByText("Updated after Maya's feedback")).toBeVisible();
});

test("the assistant asks a suggested question before sending, and can put one to the broker", async ({ page }) => {
  test.setTimeout(120_000);
  await become(page, "assistant");
  await openFile(page, "Kessler Machine Shop Inc", "Ready to send");
  const ask = yourPart(page).getByRole("region", { name: "Ask about this report" });
  const suggested = ask.getByRole("button", { name: /\?$/ });
  await expect(suggested).toHaveCount(3);
  const first = (await suggested.first().textContent())!;
  await suggested.first().click();
  await expect(ask.getByText(savedAnswers("demo-07-kessler")[0]!)).toBeVisible(PATIENTLY);
  // It isn't offered again once it's been answered.
  await expect(button(ask, first)).toHaveCount(0);
  await ask.getByLabel("Your question").fill("When was the roof last inspected?");
  await button(ask, "Ask").click();
  await expect(ask.getByText("That isn't in the papers.")).toBeVisible(PATIENTLY);
  await more(page, "Ask the broker this").click();
  await expect(ask.getByLabel("Message")).toHaveValue(/When was the roof last inspected\?/);
  await expectAccessible(page);
  await expect(button(page, "Send to underwriter")).toBeVisible();
});

test("a report made without some details says so to both people, and the assistant can still ask for them", async ({ page }) => {
  test.setTimeout(120_000);
  await become(page, "assistant");
  await openFile(page, "Lakefront Self Storage LLC", "Ready to send");
  const incomplete = page.getByText("Incomplete report", { exact: true });
  await expect(incomplete).toBeVisible();
  const missing = yourPart(page).getByRole("region", { name: "Missing details" });
  await expect(missing.getByRole("listitem").first()).toBeVisible();
  await more(page, "Ask the broker").click();
  await expect(yourPart(page).getByLabel("Message")).toHaveValue(/Lakefront/);
  await expectAccessible(page);
  await button(page, "Send email").click();
  await expect(missing).toContainText("asked for these");

  await button(page, "Send to underwriter").click();
  await button(page, "Continue as Daniel Reyes").click();
  await expect(button(page, "Decline")).toBeVisible();
  await expect(incomplete).toBeVisible();
  await expect(page.getByRole("main").getByRole("region", { name: "Missing details" })).toBeVisible();
});
