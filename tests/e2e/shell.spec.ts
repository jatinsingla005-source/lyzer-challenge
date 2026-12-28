import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const pages = [
  { name: "the home page", path: "/", heading: "Tarnfield Ledger", status: 200 },
  { name: "a missing page", path: "/nothing-here", heading: "We can't find that page", status: 404 },
];

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const { name, path, heading, status } of pages) {
  test.describe(name, () => {
    test("loads without errors, and passes axe", async ({ page }) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        // The browser itself logs the 404 of a page we asked for on purpose.
        const expected = status === 404 && message.location().url.endsWith(path);
        if (message.type() === "error" && !expected) problems.push(message.text());
      });

      const response = await page.goto(path);
      expect(response?.status()).toBe(status);
      await expect(page).toHaveTitle(/Ledger$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(problems).toEqual([]);
    });

    test("works with the keyboard, with a visible focus ring", async ({ page }) => {
      await page.goto(path);
      await page.keyboard.press("Tab");
      const skip = page.getByRole("link", { name: "Skip to content" });
      await expect(skip).toBeFocused();
      await expect(skip).toBeInViewport();
      await expect(skip).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
    });

    for (const width of [768, 1280, 1440]) {
      test(`fits at ${width}px, and with text at 200%`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await page.addStyleTag({ content: "html { font-size: 200% }" });
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
      });
    }
  });
}

test("the missing page leads back to the start", async ({ page }) => {
  await page.goto("/nothing-here");
  await page.getByRole("link", { name: "Go to the start page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tarnfield Ledger");
});
