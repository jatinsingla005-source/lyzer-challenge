import type { Page } from "@playwright/test";
import { act, become, button, expect, expectAccessible, more, openFile, tab, test, wordsOnScreen } from "../support/browser";

const KESSLER = "Kessler Machine Shop Inc";
const panel = (page: Page) => page.getByRole("complementary", { name: "Your part" });

/** Opens a report as the underwriter, once Maya has sent it. */
async function reportFor(page: Page, name = KESSLER) {
  await become(page, "assistant");
  await openFile(page, name, "Ready to send");
  await act(page, "send_to_underwriter");
  const url = page.url();
  await become(page, "underwriter");
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  return url;
}

test("a report fits its decision on the first screen, says little, and opens every source", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await reportFor(page);
  for (const choice of ["Quote", "Refer", "Decline"]) await expect(button(page, choice)).toBeInViewport({ ratio: 1 });
  for (const figure of ["Insured value", "Target premium", "Claims, 5 years", "Claims to premium"]) {
    await expect(page.getByRole("term").filter({ hasText: figure })).toBeInViewport();
  }
  expect(await wordsOnScreen(page)).toBeLessThan(300);
  await expectAccessible(page);

  // Folded rows have sources too.
  await page.getByRole("main").locator("details").evaluateAll((all) => all.forEach((each) => each.setAttribute("open", "")));
  const sources = page.getByRole("main").locator("button[data-source]");
  const count = await sources.count();
  expect(count).toBeGreaterThan(8);
  for (let index = 0; index < count; index += 1) {
    await sources.nth(index).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("status")).toHaveCount(0);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    if (index === 0) await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("a calculation shows what it was made from, and each part leads to the papers", async ({ page }) => {
  await reportFor(page);
  await page.getByRole("button", { name: /^Insured value/ }).click();
  const dialog = page.getByRole("dialog", { name: "Insured value" });
  await expect(dialog).toContainText("Buildings and contents at every location, added up.");
  await expect(dialog).toContainText("$6,900,000");
  await dialog.getByRole("button", { name: /application/ }).first().click();
  await expect(page.locator("mark").first()).toContainText("6,900,000");
});

test("the report reads well on a phone, a tablet and a laptop, with the decision above the details", async ({ page }) => {
  await reportFor(page);
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of ["Report", "Papers", "Past cases", "History"]) {
      await tab(page, name).click();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `${name} at ${width}px`).toBeLessThanOrEqual(0);
      await expectAccessible(page);
    }
    await tab(page, "Report").click();
    const [decision, details] = await Promise.all([panel(page).boundingBox(), page.getByRole("region", { name: "Business" }).boundingBox()]);
    if (width < 1024) expect(decision!.y).toBeLessThan(details!.y);
    else expect(decision!.x).toBeGreaterThan(details!.x);
  }
});

test("the decision is recorded from the report, and reopening it brings the buttons back", async ({ page }) => {
  test.setTimeout(60_000);
  await reportFor(page);
  await button(page, "Decline").click();
  await button(page, "Record decision").click();
  await expect(page.getByText("Write your reason first.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Reason/ })).toBeFocused();
  await page.getByRole("textbox", { name: /^Reason/ }).fill("The roof has leaked twice.");
  await button(page, "Record decision").click();
  await expect(panel(page).getByRole("heading", { name: "Decision: Decline" })).toBeVisible();
  await expect(button(page, "Quote")).toHaveCount(0);
  await expectAccessible(page);
  await button(page, "Reopen this decision").click();
  await page.getByRole("dialog").getByRole("textbox").fill("New photos of the roof.");
  await button(page, "Reopen this decision").last().click();
  await expect(button(page, "Quote")).toBeVisible();
});

test("the panel says who has the report when it isn't this person's turn", async ({ page }) => {
  test.setTimeout(60_000);
  const url = await reportFor(page);
  await act(page, "ask_for_more", { questions: "When was the roof last inspected?" });
  await page.reload();
  await expect(panel(page)).toContainText("Maya Brooks is getting the answer to a question.");
  await expect(button(page, "Quote")).toHaveCount(0);
  await expectAccessible(page);

  await become(page, "compliance_lead");
  await page.goto(url);
  await expect(panel(page)).toContainText("Maya Brooks is getting the answer to a question.");
  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText("When was the roof last inspected?").first()).toBeVisible();
});
