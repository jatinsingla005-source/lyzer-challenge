import type { Page } from "@playwright/test";
import { DEMO_PEOPLE } from "@/server/workspaces/create";
import { HOME } from "@/domain/navigation";
import { ROLE_NAMES, type Role } from "@/domain/people";
import { expect, expectAccessible, listLoaded, PATIENTLY, test } from "../support/browser";

const BUSINESS = "Kessler Machine Shop";
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function continueAs(page: Page, role: Role) {
  await page.getByRole("button", { name: `Continue as ${ROLE_NAMES[role]}`, exact: true }).click();
  await expect(page.getByRole("banner")).toContainText(`${DEMO_PEOPLE[role].name}, ${ROLE_NAMES[role]}`);
  await expect(heading(page)).toHaveText(HOME[role]);
}

test("the sign-in page is accessible and works by keyboard", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page)).toHaveText("Tarnfield Ledger");
  await expectAccessible(page);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Continue as Assistant" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("Submissions");
});

test("a first visit says who to start as, and an empty list says how to fill it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/^Start as Maya Brooks, the assistant\./)).toBeVisible();
  await continueAs(page, "underwriter");
  // Signing in refreshes the page in place, and its title is swapped for a moment. A fresh load has settled.
  await page.goto("/");
  await expect(page.getByText(/In this demo, that's Maya\./)).toBeVisible();
  await expectAccessible(page);
});

test("a first visit ends on the files that need something, unless the visitor picked a tab", async ({ page }) => {
  test.setTimeout(90_000);
  const selected = page.getByRole("tab", { selected: true });
  const prepared = () => expect(page.getByRole("tab", { name: "Preparing (0)" })).toBeVisible(PATIENTLY);
  await page.goto("/");
  await continueAs(page, "assistant");
  await prepared();
  await expect(selected).toHaveText("Needs information (3)");
  await expect(page.getByRole("row").filter({ hasText: "Delmar" })).toBeVisible();

  await page.getByRole("button", { name: "Start again" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("tab", { name: "Needs information (0)" })).toBeVisible();
  await page.getByRole("tab", { name: "Waiting for broker" }).click();
  await prepared();
  await expect(selected).toHaveText("Waiting for broker (0)");
});

/** Nothing has been sent to an underwriter yet, so this is the first row of "What each role can see". */
test("each role sees only what it may see, in the same workspace", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  // The assistant's queue is in tabs, and each tab says how many files it holds.
  const tabs = page.getByRole("tab", { name: /^(Needs information|Ready to send)/ });
  const files = page.getByRole("row").filter({ hasText: "TCI-" });
  const shown = async (role: Role) => {
    if (role !== "assistant") return files.count();
    let count = 0;
    for (const tab of await tabs.all()) {
      await tab.click();
      count += await files.count();
    }
    return count;
  };
  const rows: [Role, number][] = [
    ["assistant", 8],
    ["underwriter", 0],
    ["senior_underwriter", 0],
    ["compliance_lead", 8],
    ["operations_head", 8],
    ["chief_underwriting_officer", 0],
  ];
  for (const [role, count] of rows) {
    await continueAs(page, role);
    // Compliance starts with what is on hold. Everything else is under Records.
    if (role === "compliance_lead") await page.goto("/records");
    await expect(async () => {
      await page.reload();
      await listLoaded(page);
      expect(await shown(role)).toBe(count);
    }).toPass({ timeout: 30_000 });
    const names = role === "assistant" || role === "compliance_lead";
    expect((await page.content()).includes(BUSINESS), role).toBe(names);
    await expect(page.getByText("8 more files haven't been sent to an underwriter")).toHaveCount(role === "chief_underwriting_officer" ? 1 : 0);
    await expectAccessible(page);
    await page.getByRole("button", { name: "Switch role" }).click();
    await expect(heading(page)).toHaveText("Tarnfield Ledger");
  }
});

test("starting again asks first, then gives the same person a new copy", async ({ page }) => {
  await page.goto("/");
  await continueAs(page, "assistant");
  const me = async () => (await (await page.request.get("/api/me")).json()).id as string;
  const before = await me();

  await page.getByRole("button", { name: "Start again" }).click();
  const dialog = page.getByRole("dialog", { name: "Start again?" });
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await me()).toBe(before);

  await page.getByRole("button", { name: "Start again" }).click();
  await dialog.getByRole("button", { name: "Start again" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(me).not.toBe(before);
  await expect(page.getByRole("banner")).toContainText("Maya Brooks");
});

test("a refused sign-in says why", async ({ page, consoleErrors }) => {
  await page.route("**/api/auth/sign-in/demo", (route) =>
    route.fulfill({ status: 429, json: { error: { code: "too_many", message: "Too many tries. Wait a minute." } } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as Underwriter", exact: true }).click();
  await expect(page.getByText("Too many tries. Wait a minute.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as Underwriter", exact: true })).toBeEnabled();
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining("429")]);
});
