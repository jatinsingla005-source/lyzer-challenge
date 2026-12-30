import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test as base, type Page } from "@playwright/test";
import { HOME } from "@/domain/navigation";
import { ROLE_NAMES, type Role } from "@/domain/people";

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
  const { violations } = await new AxeBuilder({ page }).include(within).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.html) }))).toEqual([]);
}

export const PATIENTLY = { timeout: 30_000 };
export const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
export const more = (page: Page, title: string) => page.locator("summary").filter({ hasText: title });

export async function become(page: Page, role: Role) {
  await page.goto("/");
  if (await button(page, "Switch role").count()) await button(page, "Switch role").click();
  await button(page, `Continue as ${ROLE_NAMES[role]}`).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME[role]);
}

/** A list shows grey bars until the server has sent it. */
export const listLoaded = (page: Page) => expect(page.getByText("Loading", { exact: true })).toHaveCount(0);

/** Opens a file once the worker has prepared it. */
export async function openFile(page: Page, name: string, status: string) {
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(async () => {
    await page.reload();
    await page.getByRole("tab", { name: status }).click();
    await expect(row).toBeVisible({ timeout: 500 });
  }).toPass(PATIENTLY);
  await row.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}
