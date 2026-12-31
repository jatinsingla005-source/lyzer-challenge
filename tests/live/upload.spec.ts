import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { ROLE_NAMES } from "@/domain/people";
import { button, expect, switchTo, test, yourPart } from "../support/browser";

const FOLDER = "data/generated/practice/practice-02-maple-hollow";

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Each correction prepares the report again, so this waits until it no longer holds the report. */
async function correctDate(page: Page, name: string, date: string) {
  await button(yourPart(page), `Correct it: ${name}`).click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: new RegExp(`^${name}`, "i") }).fill(date);
  await form.getByLabel("How do you know?").fill("The broker gave a new date by phone.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(button(yourPart(page), `Correct it: ${name}`)).toHaveCount(0);
}

test("a new submission goes from an upload to a decision, read by the real agents", async ({ page }) => {
  test.setTimeout(240_000);
  const email = JSON.parse(readFileSync(`${FOLDER}/email.json`, "utf8")) as { from: { name: string; email: string }; subject: string; text: string; attachments: string[] };
  await page.goto("/");
  await page.getByRole("button", { name: `Continue as ${ROLE_NAMES.assistant}` }).click();
  await page.getByRole("link", { name: "New submission" }).click();
  await page.getByLabel("Broker's name").fill(email.from.name);
  await page.getByLabel("Broker's email address").fill(email.from.email);
  await page.getByLabel("Subject").fill(email.subject);
  await page.getByLabel("Email text").fill(email.text);
  await page.locator('input[type="file"]').setInputFiles(email.attachments.map((name) => `${FOLDER}/${name}`));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page).toHaveURL(/\/submissions\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const file = page.url();
  await expect(page.getByRole("button", { name: /^Insured value/ })).toBeVisible({ timeout: 200_000 });
  await expect(page.getByText("$7,325,000").first()).toBeVisible();

  // The practice file is older than today, so its start date has passed and its claims history is too old. The broker gave new dates by phone.
  await correctDate(page, "claims history correct as of", daysFromNow(-7));
  await correctDate(page, "cover starts", daysFromNow(60));
  await page.getByRole("button", { name: "Send to underwriter" }).first().click();
  await expect(page.getByRole("button", { name: "Send to underwriter" })).toHaveCount(0);

  await switchTo(page, "underwriter");
  await expect(page).toHaveURL(file);
  await button(page, "Quote").click();
  await page.getByRole("textbox", { name: /^Reason/ }).fill("Low-hazard stock and a light claims record.");
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByText("Reply not sent")).toBeVisible();
});
