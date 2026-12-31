import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test as base, type Page } from "@playwright/test";
import { HOME } from "@/domain/navigation";
import { DEMO_PEOPLE, ROLE_NAMES, type Role } from "@/domain/people";

export { expect };

/** A test also fails if the page logs an error. */
export const test = base.extend<{ consoleErrors: string[] }>({
  // Sign-in is limited by address, so each test comes from its own, as separate visitors would.
  extraHTTPHeaders: async ({}, provide, { workerIndex, testId }) => {
    const last = 1 + (Number.parseInt(testId.slice(-6), 16) % 250);
    await provide({ "x-real-ip": `198.51.${100 + (workerIndex % 100)}.${last}` });
  },
  consoleErrors: [
    async ({ page }, provide) => {
      const errors: string[] = [];
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      page.on("pageerror", (error) => errors.push(error.message));
      await provide(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export async function expectAccessible(page: Page, within = "html") {
  // A button that's changing colour is read halfway between the two.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)));
  const { violations } = await new AxeBuilder({ page }).include(within).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.html) }))).toEqual([]);
}

export const PATIENTLY = { timeout: 30_000 };
export const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
export const more = (page: Page, title: string) => page.locator("summary").filter({ hasText: title });

export const nameOf = (role: Role) => `${DEMO_PEOPLE[role].name} ${ROLE_NAMES[role]}`;
/** Opens the menu that holds everything about the person who is signed in. */
export const personMenu = (page: Page) => page.getByRole("banner").getByRole("button", { name: new RegExp(`(${Object.values(ROLE_NAMES).join("|")})$`) });
export const signedInAs = (page: Page, role: Role) => expect(personMenu(page)).toHaveAccessibleName(nameOf(role), PATIENTLY);

export async function switchTo(page: Page, role: Role) {
  await personMenu(page).click();
  await page.getByRole("menuitemradio", { name: nameOf(role) }).click();
  await signedInAs(page, role);
}

/** From the first screen. Only the two people with a card are there from the start. */
export async function startAs(page: Page, role: Role) {
  if (role !== "assistant" && role !== "underwriter") await more(page, "Other roles").click();
  await button(page, `Continue as ${ROLE_NAMES[role]}`).click();
}

export async function become(page: Page, role: Role) {
  await page.goto("/");
  if (await personMenu(page).count()) await switchTo(page, role);
  else await startAs(page, role);
  await signedInAs(page, role);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME[role]);
}

/** A list shows grey bars until the server has sent it. */
export const listLoaded = (page: Page) => expect(page.getByText("Loading", { exact: true })).toHaveCount(0);

/** Opens a case from the list, once it has got as far as this status. */
export async function openFile(page: Page, name: string, status: string) {
  const row = page.getByRole("row").filter({ hasText: name }).filter({ hasText: status });
  await expect(async () => {
    await page.goto("/cases");
    await listLoaded(page);
    await expect(row).toBeVisible({ timeout: 500 });
  }).toPass(PATIENTLY);
  await row.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** The reader's own part of a report, on the right. */
export const yourPart = (page: Page) => page.getByRole("complementary", { name: "Your part" });

/** What the person deciding can do, always in view at the bottom of the report. */
export const decisionBar = (page: Page) => page.getByRole("region", { name: "Your decision" });
export const mainMenu = (page: Page) => page.getByRole("navigation", { name: "Main" });

export const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });

/** The words someone sees in the page's own part, without what's folded away or only read aloud. */
export const wordsOnScreen = (page: Page) =>
  page.locator("main").evaluate((main: HTMLElement) => {
    const hidden = [...main.querySelectorAll<HTMLElement>(".sr-only")];
    hidden.forEach((element) => (element.style.display = "none"));
    const { length } = main.innerText.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
    hidden.forEach((element) => (element.style.display = ""));
    return length;
  });

/** Does one thing to a file through the API, for the steps a test isn't about. */
export async function act(page: Page, action: string, input: object = {}) {
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const status = await page.evaluate(
    async ([file, name, body]) => {
      const { version } = (await (await fetch(`/api/submissions/${file}`)).json()) as { version: number };
      const request = JSON.stringify({ requestId: crypto.randomUUID(), version, input: body });
      return (await fetch(`/api/submissions/${file}/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: request })).status;
    },
    [id, action, input] as const,
  );
  expect(status, action).toBe(200);
}
