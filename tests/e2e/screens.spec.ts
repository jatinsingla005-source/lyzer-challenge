import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { linksFor } from "@/domain/navigation";
import { DEMO_PEOPLE, ROLES, type Role } from "@/domain/people";
import { become, button, expect, expectAccessible, listLoaded, more, nameOf, openFile, PATIENTLY, personMenu, signedInAs, tab, test } from "../support/browser";

const LARGE = "Benning Hotels Inc";
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const linksOf = (role: Role) => linksFor({ kind: "person", id: "", workspaceId: "", name: "", role, authorityLimit: null });

/** Moves with the Tab key alone, as someone without a mouse does. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible(PATIENTLY);
  for (let presses = 0; presses < 150; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("The Tab key never reached it.");
}
async function press(page: Page, target: Locator, key = "Enter") {
  await tabTo(page, target);
  await page.keyboard.press(key);
}
async function type(page: Page, target: Locator, text: string) {
  await tabTo(page, target);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(text);
}
async function switchTo(page: Page, role: Role) {
  await press(page, personMenu(page));
  await expect(page.getByRole("menuitemradio").first()).toBeFocused();
  await page.keyboard.type(DEMO_PEOPLE[role].name.split(" ")[0]!);
  await expect(page.getByRole("menuitemradio", { name: nameOf(role) })).toBeFocused();
  await page.keyboard.press("Enter");
  await signedInAs(page, role);
  // An open report stays open for someone who may see it, so they go to their own first screen.
  await press(page, page.getByRole("link", { name: linksOf(role)[0]!.label, exact: true }));
  await expect(heading(page)).toHaveText(linksOf(role)[0]!.label);
}
/** Moves between tabs with the arrow keys. */
async function selectTab(page: Page, name: RegExp) {
  const selected = page.getByRole("tab", { selected: true });
  await tabTo(page, selected);
  for (let presses = 0; presses < 8; presses += 1) {
    const current = (await selected.textContent()) ?? "";
    if (name.test(current)) return;
    await page.keyboard.press("ArrowRight");
    await expect(selected).not.toHaveText(current);
  }
  throw new Error("The arrow keys never reached the tab.");
}

test("each role's main work can be done with the keyboard alone", async ({ page }) => {
  test.setTimeout(150_000);
  await become(page, "assistant");
  await openFile(page, LARGE, "Ready to send");
  await press(page, button(page, "Send to underwriter").first());
  await expect(button(page, "Send to underwriter")).toHaveCount(0);

  await switchTo(page, "underwriter");
  await press(page, page.getByRole("link", { name: LARGE }));
  await expect(heading(page)).toHaveText(LARGE);
  await expect(button(page, "Quote")).toBeDisabled();
  await press(page, button(page, "Refer"));
  await expect(button(page, "Refer")).toHaveAttribute("aria-pressed", "true");
  await type(page, page.getByRole("textbox", { name: /^Reason/ }), "Above my limit.");
  await press(page, button(page, "Record referral"));
  await expect(button(page, "Record referral")).toHaveCount(0);

  await switchTo(page, "senior_underwriter");
  await press(page, page.getByRole("link", { name: LARGE }));
  await expect(page.getByText("This has been done, so Ellen Park decides now.")).toBeVisible();
  await expect(heading(page)).toHaveText(LARGE);
  await press(page, button(page, "Quote"), "Space");
  await type(page, page.getByRole("textbox", { name: /^Reason/ }), "Modern building with sprinklers.");
  await press(page, button(page, "Record decision"));
  await press(page, button(page, "Send email"));
  await expect(page.getByText("The broker has been told")).toBeVisible();

  await switchTo(page, "compliance_lead");
  await press(page, page.getByRole("link", { name: "Records", exact: true }));
  await expect(heading(page)).toHaveText("Records");
  await press(page, page.getByRole("link", { name: LARGE }));
  await expect(page.getByText("Nothing in the record has been changed or removed.")).toBeVisible();
  await expectAccessible(page);
  const download = page.waitForEvent("download");
  await press(page, button(page, "Export this record"));
  expect((await download).suggestedFilename()).toMatch(/^TCI-.+-record\.json$/);

  await switchTo(page, "operations_head");
  await press(page, page.getByRole("link", { name: "Rules", exact: true }));
  await press(page, page.getByRole("link", { name: "Suggest a change" }));
  await expect(heading(page)).toHaveText("Suggest a rule change");
  const limit = page.getByLabel("Total insured value above");
  await type(page, limit, "-5");
  await type(page, page.getByLabel("Why change this?"), "Fewer large risks.");
  await press(page, button(page, "Ask for approval"));
  await expect(page.getByText("Enter whole dollars above zero, such as 25,000,000.")).toBeVisible();
  await expect(limit).toBeFocused();
  await type(page, limit, "7,000,000");
  await press(page, button(page, "Ask for approval"));
  await expect(page.getByRole("heading", { name: "A rule change is waiting for approval" })).toBeVisible();
  await expect(button(page, "Approve")).toHaveCount(0);
  await expectAccessible(page);

  await switchTo(page, "chief_underwriting_officer");
  await press(page, page.getByRole("link", { name: /rule change/i }));
  await expect(page.getByText(/We tried this on \d+ files/)).toBeVisible();
  await press(page, button(page, "Approve"));
  await press(page, button(page, "Put into use"));
  await expect(page.getByRole("heading", { name: "An approved change isn't in use yet" })).toHaveCount(0);
  await selectTab(page, /^Versions/);
  await expect(page.getByRole("row").filter({ hasText: "Fewer large risks." })).toContainText("In use");
});

test("S53 search finds a file by business, broker or reference, and only what the person may see", async ({ page }) => {
  await become(page, "assistant");
  await openFile(page, LARGE, "Ready to send");
  await page.goto("/");
  await listLoaded(page);
  const search = page.getByRole("searchbox", { name: "Search" });
  const results = page.getByRole("search").getByRole("link");
  await search.fill("benning");
  await expect(results).toHaveCount(1);
  await expectAccessible(page);
  const reference = /TCI-[\d-]+/.exec((await results.textContent()) ?? "")![0];
  await search.fill(reference);
  await expect(results).toContainText(LARGE);
  await search.fill("zzzz");
  await expect(page.getByText("No files match.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("No files match.")).toBeHidden();
  await search.fill("benning");
  await page.keyboard.press("Enter");
  await expect(results).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText(LARGE);

  await become(page, "underwriter");
  await search.fill("benning");
  await expect(page.getByText("No files match.")).toBeVisible();
  await become(page, "operations_head");
  await search.fill("benning");
  await expect(page.getByText("No files match.")).toBeVisible();
  await search.fill(reference);
  await expect(results).toHaveCount(1);
  await expect(results).not.toContainText("Benning");
});

test("S54 the compliance lead exports the full record of a decision, and the export is itself recorded", async ({ page }) => {
  await become(page, "assistant");
  await openFile(page, LARGE, "Ready to send");
  await become(page, "compliance_lead");
  await page.getByRole("link", { name: "Records", exact: true }).click();
  await page.getByRole("link", { name: LARGE }).click();
  const download = page.waitForEvent("download");
  await button(page, "Export this record").click();
  const saved = JSON.parse(readFileSync(await (await download).path(), "utf8")) as Record<string, unknown>;
  expect(JSON.stringify(saved)).toContain("submission.received");
  expect(JSON.stringify(saved)).toContain("recommendation.written");
  await page.reload();
  await expect(page.locator("#record, section").filter({ hasText: /export/i }).first()).toBeVisible();
});

test("S44 shows how long a quiet broker has been waiting, with a reminder already written", async ({ page }) => {
  await become(page, "assistant");
  await openFile(page, "Delmar Print Works Inc", "Needs information");
  await button(page, "Send email").click();
  await expect(button(page, "Simulate broker reply")).toBeVisible();
  await more(page, "Send a reminder").click();
  await expect(page.getByLabel("Message")).toHaveValue(/Delmar/);
  await button(page, "Send reminder").click();
  await tab(page, "History").click();
  await more(page, "The record").click();
  await expect(page.getByText(/reminder/i).first()).toBeVisible();
  await page.goto("/reports");
  await page.getByRole("link", { name: /^Waiting for broker/ }).click();
  await expect(page.getByRole("columnheader", { name: "Waiting" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Delmar" })).toContainText(/Since today|working day/);
});

test("S40 compliance sees which name matched, and clears it", async ({ page }) => {
  await become(page, "assistant");
  await openFile(page, LARGE, "Ready to send");
  const path = new URL(page.url()).pathname;
  const status = await page.evaluate(async (id) => {
    const { version } = (await (await fetch(`/api/submissions/${id}`)).json()) as { version: number };
    const input = { facts: [{ key: "insured.name", value: "Tavrin Industrial" }], reason: "The name on the lease" };
    const body = JSON.stringify({ requestId: crypto.randomUUID(), version, input });
    return (await fetch(`/api/submissions/${id}/correct_fact`, { method: "POST", headers: { "Content-Type": "application/json" }, body })).status;
  }, path.split("/").pop()!);
  expect(status).toBe(200);

  await become(page, "compliance_lead");
  await expect(async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Tavrin Industrial" })).toBeVisible({ timeout: 1_000 });
  }).toPass(PATIENTLY);
  await expectAccessible(page);
  await page.getByRole("link", { name: "Tavrin Industrial" }).click();
  const hold = page.getByRole("region", { name: "Possible sanctions match" });
  await expect(hold.getByText("Tavrin Industrial Supply", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await button(page, "Clear the match").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("A different company in another state.");
  await button(page, "Clear the match").last().click();
  await expect(hold).toHaveCount(0);
});

test("the Holds page says how to see one in the demo, and following it works", async ({ page }) => {
  await become(page, "compliance_lead");
  await expect(page.getByText(/open Lakefront Self Storage LLC, and change its business name to Tavrin Industrial/)).toBeVisible();
  await become(page, "assistant");
  await openFile(page, "Lakefront Self Storage LLC", "Ready to send");
  await tab(page, "Papers").click();
  await page.getByRole("button", { name: "Change business name, the business" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Business name" }).fill("Tavrin Industrial");
  await dialog.getByRole("textbox", { name: "How do you know?" }).fill("Trying a possible match.");
  await button(page, "Save").click();
  await expect(dialog).toBeHidden();
  await become(page, "compliance_lead");
  await expect(async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Tavrin Industrial" })).toBeVisible({ timeout: 1_000 });
  }).toPass(PATIENTLY);
});

test("every screen is accessible and never scrolls sideways, on a laptop and on a phone", async ({ page }) => {
  test.setTimeout(150_000);
  for (const role of ROLES) {
    await become(page, role);
    const screens = linksOf(role).map(({ href }) => href);
    if (role === "assistant") screens.push("/submissions/new");
    if (role === "operations_head") screens.push("/rules/change");
    for (const screen of screens) {
      await page.goto(screen);
      await listLoaded(page);
      const tabs = page.getByRole("tab");
      for (let tab = 0; tab < Math.max(1, await tabs.count()); tab += 1) {
        if (await tabs.count()) await tabs.nth(tab).click();
        for (const width of [1280, 768, 390]) {
          await page.setViewportSize({ width, height: 800 });
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(over, `${role} ${screen} tab ${tab} at ${width}px`).toBeLessThanOrEqual(0);
        }
        await expectAccessible(page);
        await page.setViewportSize({ width: 1280, height: 800 });
      }
    }
  }
});

test("a screen that isn't for this role sends them to their own work", async ({ page }) => {
  // Someone who starts as the underwriter gets a full desk first, which has its own test.
  await become(page, "assistant");
  await become(page, "underwriter");
  for (const screen of ["/submissions/new", "/people", "/results", "/records", "/rules/change", "/records/00000000-0000-4000-8000-000000000000"]) {
    await page.goto(screen);
    await expect(page, screen).toHaveURL(/:\d+\/(rules)?$/);
  }
});

test("a very long name and a very large value don't break the layout", async ({ page }) => {
  const long = "Northwestern-Consolidated-Manufacturing-And-Distribution-Hold";
  await page.route("**/api/submissions", async (route) => {
    const answer = await route.fetch();
    const body = await answer.text();
    await route.fulfill({ response: answer, body: body.replaceAll(LARGE, long) });
  });
  await become(page, "assistant");
  await openFile(page, LARGE, "Ready to send");
  await page.goto("/reports");
  await listLoaded(page);
  // The page is drawn on the server, so the long text is put into the row that's already there. React has to have taken the row over first, or it reports text it didn't expect.
  await page.waitForFunction((name) => {
    const link = [...document.querySelectorAll("td a")].find(({ textContent }) => textContent === name);
    return link !== undefined && Object.keys(link).some((key) => key.startsWith("__reactProps"));
  }, LARGE);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const over = await page.evaluate(
      ([from, to]) => {
        const link = [...document.querySelectorAll("td a")].find(({ textContent }) => textContent === from || textContent === to)!;
        link.textContent = to!;
        const money = [...link.closest("tr")!.querySelectorAll("td")].find(({ textContent }) => textContent?.startsWith("$"))!;
        money.textContent = "$100,000,000";
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      },
      [LARGE, long],
    );
    expect(over, `${width}px`).toBeLessThanOrEqual(0);
  }
  await page.getByRole("searchbox", { name: "Search" }).fill("northwestern");
  const result = page.getByRole("search").getByRole("link");
  await expect(result).toContainText(long);
  expect(await result.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});
