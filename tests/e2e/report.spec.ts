import type { Page } from "@playwright/test";
import { act, become, button, decisionBar, expect, expectAccessible, more, openFile, PATIENTLY, tab, test, wordsOnScreen, yourPart } from "../support/browser";

const KESSLER = "Kessler Machine Shop Inc";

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
  for (const choice of ["Quote", "Refer", "Decline"]) await expect(button(decisionBar(page), choice)).toBeInViewport({ ratio: 1 });
  await expect(yourPart(page).getByRole("heading", { name: "Recommendation" })).toBeInViewport();
  await expect(yourPart(page).getByRole("region", { name: "Check before you decide" })).toBeInViewport();
  await expect(page.getByRole("definition").filter({ hasText: "Today" })).toBeVisible();
  await expect(page.getByText(/reply due|urgent/i)).toHaveCount(0);
  for (const figure of ["Insured value", "Target premium", "Claims, 5 years", "Claims to premium"]) {
    await expect(page.getByRole("term").filter({ hasText: figure })).toBeInViewport();
  }
  expect(await wordsOnScreen(page)).toBeLessThan(300);
  await expectAccessible(page);
  // The buttons stay in view all the way down.
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 5_000);
  for (const choice of ["Quote", "Refer", "Decline"]) await expect(button(decisionBar(page), choice)).toBeInViewport({ ratio: 1 });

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
    const [decision, details] = await Promise.all([yourPart(page).boundingBox(), page.getByRole("region", { name: "Business" }).boundingBox()]);
    if (width < 1024) expect(decision!.y).toBeLessThan(details!.y);
    else expect(decision!.x).toBeGreaterThan(details!.x);
  }
});

test("the decision is recorded from the report, and reopening it brings the buttons back", async ({ page }) => {
  test.setTimeout(60_000);
  await reportFor(page);
  const bar = decisionBar(page);
  // Changing their mind costs nothing.
  await button(bar, "Quote").click();
  await expect(bar.getByRole("textbox", { name: /^Conditions/ })).toBeVisible();
  // While they write, the only other things here are recording it, going back, and the other two choices.
  await expect(bar.getByRole("button")).toHaveText(["Record decision", "Cancel", "Quote", "Refer", "Decline"]);
  await button(bar, "Cancel").click();
  await expect(bar.getByRole("textbox")).toHaveCount(0);
  await button(bar, "Decline").click();
  await expectAccessible(page);
  await button(page, "Record decision").click();
  await expect(page.getByText("Write your reason first.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Reason/ })).toBeFocused();
  await page.getByRole("textbox", { name: /^Reason/ }).fill("The roof has leaked twice.");
  await button(page, "Record decision").click();
  await expect(yourPart(page).getByRole("heading", { name: "Decision: Decline" })).toBeVisible();
  await expect(button(page, "Quote")).toHaveCount(0);
  await expectAccessible(page);
  // Until the broker knows, it stays among the open cases, under its own filter.
  await page.goto("/cases");
  await page.getByRole("navigation", { name: "Filter by status" }).getByRole("link", { name: /^Decided/ }).click();
  await page.getByRole("link", { name: KESSLER }).click();
  await button(page, "Reopen this decision").click();
  await page.getByRole("dialog").getByRole("textbox").fill("New photos of the roof.");
  await button(page, "Reopen this decision").last().click();
  await expect(button(page, "Quote")).toBeVisible();
});

test("a decision waits under Approvals until the broker is told, and is then a finished report", async ({ page }) => {
  test.setTimeout(60_000);
  await reportFor(page);
  await act(page, "decline", { reason: "The roof has leaked twice." });
  // It waits for the reply under Approvals. Once the broker knows, it's a finished report that says who decided and how fast.
  await page.goto("/approvals");
  await page.getByRole("link", { name: `Send the broker your decision on ${KESSLER}` }).click();
  await button(page, "Send email").click();
  await expect(page.getByText("The broker has been told")).toBeVisible();
  await page.goto("/cases");
  await expect(page.getByRole("link", { name: KESSLER })).toHaveCount(0);
  await page.goto("/reports");
  const finished = page.getByRole("row").filter({ hasText: KESSLER });
  await expect(finished).toContainText("Declined");
  await expect(finished).toContainText("Daniel Reyes");
  await expect(finished).toContainText("Under an hour");
  await expectAccessible(page);
  await page.goto("/");
  await expect(page.getByRole("listitem").filter({ hasText: "Usual time to reply" })).toContainText("Under an hour");
  // With nothing left to decide, Home still says how fast the replies were.
  await expect(page.getByRole("listitem").filter({ hasText: "To decide" })).toContainText("0");
});

test("the panel says who has the report when it isn't this person's turn", async ({ page }) => {
  test.setTimeout(60_000);
  const url = await reportFor(page);
  await act(page, "ask_for_more", { questions: "When was the roof last inspected?" });
  await page.reload();
  await expect(yourPart(page)).toContainText("Maya Brooks is getting the answer to a question.");
  await expect(button(page, "Quote")).toHaveCount(0);
  await expectAccessible(page);
  // It has left the underwriter's Approvals, and is still among their cases.
  await openFile(page, KESSLER, "Needs information");

  await become(page, "compliance_lead");
  await page.goto(url);
  await expect(yourPart(page)).toContainText("Maya Brooks is getting the answer to a question.");
  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText("When was the roof last inspected?").first()).toBeVisible();
});

test("the underwriter asks about a report, opens the source, and can send an unanswered question back", async ({ page }) => {
  test.setTimeout(120_000);
  await reportFor(page);
  await button(decisionBar(page), "Ask a question").click();
  const ask = page.getByRole("dialog", { name: "Ask about this report" });
  const box = ask.getByRole("textbox", { name: "Your question" });
  await button(ask, "Ask").click();
  await expect(ask.getByRole("alert").filter({ hasText: "Write a question first." })).toBeVisible();
  await box.fill("What do they do?");
  await box.press("Enter");
  await expect(ask.getByText("This is what the business does.")).toBeVisible(PATIENTLY);
  await expect(box).toHaveValue("");
  await expectAccessible(page);
  await button(ask, "This is what the business does.").click();
  const source = page.getByRole("dialog", { name: "Where this comes from" });
  await expect(source).toContainText("application");
  // The new panel is on top a moment after it's drawn. Escape then closes only that one.
  await expect(source).toHaveCSS("pointer-events", "auto");
  await page.keyboard.press("Escape");
  await expect(source).toHaveCount(0);

  await box.fill("When was the roof last inspected?");
  await button(ask, "Ask").click();
  await expect(ask.getByText("That isn't in the papers.")).toBeVisible(PATIENTLY);
  await more(page, "Earlier questions").click();
  await expect(ask.getByText("What do they do?")).toBeVisible();
  await button(ask, "Ask the broker this").click();
  const back = page.getByRole("dialog", { name: "Ask for more information" });
  await expect(back.getByRole("textbox")).toHaveValue("When was the roof last inspected?");
  await expectAccessible(page);
  // The decision is still theirs to make, and nothing about the report changed.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(button(page, "Quote")).toBeVisible();
  await button(decisionBar(page), "Ask a question").click();
  await button(ask, "Ask the broker this").click();
  await button(back, "Send back").click();
  await expect(yourPart(page)).toContainText("Maya Brooks is getting the answer to a question.");
  await expect(ask).toHaveCount(0);

  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText("Answered a question about the report").first()).toBeVisible();
});
