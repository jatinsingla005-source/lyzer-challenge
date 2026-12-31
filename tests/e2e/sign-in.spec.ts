import type { Page } from "@playwright/test";
import { HOME, WORKS_IN_REPORTS } from "@/domain/navigation";
import { ROLE_NAMES, type Role, ROLES } from "@/domain/people";
import { become, expect, expectAccessible, listLoaded, more, nameOf, openFile, PATIENTLY, personMenu, signedInAs, startAs, switchTo, test } from "../support/browser";

const BUSINESS = "Kessler Machine Shop";
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function continueAs(page: Page, role: Role) {
  await startAs(page, role);
  await signedInAs(page, role);
  await expect(heading(page)).toHaveText(HOME[role]);
}

/** Picks something from the menu under the person's name. */
async function choose(page: Page, name: string) {
  await personMenu(page).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("switching person stays on a report they may see, and goes Home from one they may not", async ({ page }) => {
  test.setTimeout(90_000);
  await become(page, "assistant");
  await openFile(page, `${BUSINESS} Inc`, "Ready to send");
  const report = page.url();
  await switchTo(page, "underwriter");
  await expect(heading(page)).toHaveText("Home");
  expect(new URL(page.url()).pathname).toBe("/");

  await switchTo(page, "assistant");
  await page.goto(report);
  await page.getByRole("button", { name: "Send to underwriter" }).first().click();
  await expect(page.getByRole("button", { name: "Send to underwriter" })).toHaveCount(0);
  await switchTo(page, "underwriter");
  await expect(heading(page)).toContainText(BUSINESS);
  expect(page.url()).toBe(report);
});

test("a report stays open when the person changes while the page is still loading again", async ({ page, context }) => {
  test.setTimeout(90_000);
  await become(page, "assistant");
  await openFile(page, `${BUSINESS} Inc`, "Ready to send");
  const report = page.url();

  // Sending loads the page again. That request keeps Maya's sign-in, and reaches the server after Daniel's has replaced it.
  const signedIn = page.waitForResponse("**/api/auth/sign-in/demo");
  let sentHome = () => {};
  const answered = new Promise<void>((resolve) => (sentHome = resolve));
  await page.route(`${report}?_rsc=*`, async (route) => {
    const headers = route.request().headers();
    if (headers["next-router-prefetch"]) return route.continue();
    const cookie = (await context.cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
    await page.unroute(`${report}?_rsc=*`);
    await signedIn;
    await route.fulfill({ response: await route.fetch({ headers: { ...headers, cookie } }) });
    sentHome();
  });
  await page.route("**/api/submissions", async (route) => {
    await answered;
    await expect(heading(page)).toHaveText("Home");
    await route.continue();
  });

  const sent = page.waitForResponse("**/send_to_underwriter");
  await page.getByRole("button", { name: "Send to underwriter" }).first().click();
  await sent;
  await switchTo(page, "underwriter");
  await expect(heading(page)).toContainText(BUSINESS);
  expect(page.url()).toBe(report);
});

test("the menu under a person's name works by keyboard and says who is signed in", async ({ page }) => {
  await become(page, "assistant");
  await personMenu(page).press("Enter");
  await expect(page.getByRole("menuitemradio", { name: nameOf("assistant") })).toBeChecked();
  await expect(page.getByRole("menuitemradio", { name: nameOf("assistant") })).toBeFocused();
  // The page behind an open menu is inert, so only the menu is scanned.
  await expectAccessible(page, "[role=menu]");
  await page.keyboard.press("Escape");
  await expect(personMenu(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: nameOf("underwriter") })).toBeFocused();
  await page.keyboard.press("Enter");
  await signedInAs(page, "underwriter");
});

for (const width of [1440, 1280, 768]) {
  test(`the menu and Home fit and are accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await become(page, "assistant");
    await listLoaded(page);
    await expectAccessible(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // Beside the page on a computer, above it on a tablet.
    const [menu, main] = [await page.getByRole("banner").boundingBox(), await page.getByRole("main").boundingBox()];
    if (width >= 1024) expect(main!.x).toBeGreaterThanOrEqual(menu!.x + menu!.width);
    else expect(main!.y).toBeGreaterThanOrEqual(menu!.y + menu!.height);
  });
}

test("the first screen shows two people, and the other four once they're asked for", async ({ page }) => {
  await page.goto("/");
  const start = page.getByRole("button", { name: /^Continue as / });
  await expect(start).toHaveText(["Continue as Assistant", "Continue as Underwriter"]);
  await more(page, "Other roles").click();
  await expect(start).toHaveText(ROLES.map((role) => `Continue as ${ROLE_NAMES[role]}`));
  await expectAccessible(page);
  await page.getByRole("button", { name: "Continue as Compliance lead", exact: true }).click();
  await signedInAs(page, "compliance_lead");
});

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
  await expect(heading(page)).toHaveText("Home");
});

test("a first visit says who to start as, and an empty desk leads back to the assistant's reports", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/^Start as Maya Brooks, the assistant\./)).toBeVisible();
  await expect(page.getByRole("region", { name: "Prepare reports" })).toContainText("Maya Brooks");
  await expect(page.getByRole("region", { name: "Decide reports" })).toContainText("Daniel Reyes");
  await continueAs(page, "assistant");
  // Nothing has been sent yet, and whoever switches from Maya sends it themself.
  await switchTo(page, "underwriter");
  await expect(page.getByRole("heading", { name: "Nothing to decide yet" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "See Maya's reports" }).click();
  await signedInAs(page, "assistant");
});

test("a first visit fills up by itself, and a filter the visitor picked stays picked", async ({ page }) => {
  test.setTimeout(90_000);
  const todo = page.getByRole("region", { name: "To do" });
  const filter = (name: RegExp) => page.getByRole("navigation", { name: "Filter by status" }).getByRole("link", { name });
  await page.goto("/");
  await continueAs(page, "assistant");
  await expect(todo.getByRole("listitem").filter({ hasText: "Delmar" })).toContainText("Year built is missing for Akron.", PATIENTLY);
  await expect(page.getByRole("status").filter({ hasText: "being prepared" })).toHaveCount(0, PATIENTLY);
  await expect(page.getByRole("link", { name: /^Missing details/ })).toContainText("3");

  await choose(page, "Reset demo");
  await page.getByRole("dialog").getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/cases");
  await expect(filter(/^Needs information/)).toBeVisible(PATIENTLY);
  await filter(/^Needs information/).click();
  await expect(filter(/^Needs information/)).toHaveAttribute("aria-current", "true");
  await expect(filter(/^Preparing/)).toHaveCount(0, PATIENTLY);
  await expect(filter(/^Needs information/)).toHaveAttribute("aria-current", "true");
  await expect(filter(/^Needs information/)).toContainText("3");
});

/** Nothing has been sent to an underwriter yet, so this is the first row of "What each role can see". */
test("each role sees only what it may see, in the same workspace", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const files = page.getByRole("row").filter({ hasText: "TCI-" });
  const rows: [Role, number][] = [
    ["assistant", 8],
    ["underwriter", 0],
    ["senior_underwriter", 0],
    ["compliance_lead", 8],
    ["operations_head", 8],
    ["chief_underwriting_officer", 0],
  ];
  for (const [role, count] of rows) {
    await (role === "assistant" ? continueAs(page, role) : switchTo(page, role));
    if (role !== "compliance_lead") await expect(heading(page)).toHaveText(HOME[role]);
    // Compliance starts with what is on hold. Everything else is under Records.
    if (role === "compliance_lead") await page.goto("/records");
    // The assistant and the underwriter have an overview first, and every open case under Cases.
    if (WORKS_IN_REPORTS.includes(role)) await page.goto("/cases");
    await expect(async () => {
      await page.reload();
      await listLoaded(page);
      expect(await files.count()).toBe(count);
    }).toPass({ timeout: 30_000 });
    const names = role === "assistant" || role === "compliance_lead";
    expect((await page.content()).includes(BUSINESS), role).toBe(names);
    await expect(page.getByText("8 more files haven't been sent to an underwriter")).toHaveCount(role === "chief_underwriting_officer" ? 1 : 0);
    await expectAccessible(page);
    // The next one switches from Home, as it does from anywhere that isn't a report.
    await page.goto("/");
  }
  await choose(page, "Sign out");
  await expect(heading(page)).toHaveText("Tarnfield Ledger");
});

test("starting again asks first, then gives the same person a new copy", async ({ page }) => {
  await page.goto("/");
  await continueAs(page, "assistant");
  const me = async () => (await (await page.request.get("/api/me")).json()).id as string;
  const before = await me();

  await choose(page, "Reset demo");
  const dialog = page.getByRole("dialog", { name: "Reset the demo?" });
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await me()).toBe(before);
  await expect(personMenu(page)).toBeFocused();

  await choose(page, "Reset demo");
  await dialog.getByRole("button", { name: "Reset demo" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(me).not.toBe(before);
  await signedInAs(page, "assistant");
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
