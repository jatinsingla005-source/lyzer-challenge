import { spawnSync } from "node:child_process";
import { testDatabaseUrl } from "../support/database";
import { expect, expectAccessible, test } from "../support/browser";

test("health reports the database and the worker separately", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", database: "ok", worker: "ok", backup: "none" });
});

test("every answer has the security headers, and pages only run their own scripts", async ({ page, request, consoleErrors }) => {
  const policyOf = async (path: string) => {
    const response = await request.get(path);
    expect(response.headers()).toMatchObject({
      "strict-transport-security": expect.stringContaining("max-age="),
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
    });
    return response.headers()["content-security-policy"];
  };
  await policyOf("/api/health");
  const [first, second] = [await policyOf("/"), await policyOf("/")];
  expect(first).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(first).toContain("frame-ancestors 'none'");
  expect(second).not.toBe(first);

  await page.goto("/");
  const ran = await page.evaluate(() => {
    const script = document.createElement("div");
    script.innerHTML = "<img src='data:,' onerror='window.injected = true'>";
    document.body.append(script);
    return new Promise((resolve) => setTimeout(() => resolve("injected" in window), 500));
  });
  expect(ran).toBe(false);
  // The browser reports what it blocked, which is the only error allowed here.
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining("Executing inline event handler violates")]);
});

test("a job added by the web app is completed by the worker, and checks are limited", async ({ request, baseURL }) => {
  const headers = { origin: baseURL! };
  const check = () => request.post("/api/system-check", { headers, data: {} });
  expect((await check()).status()).toBe(401);
  expect((await request.post("/api/auth/sign-in/demo", { headers, data: { role: "operations_head" } })).status()).toBe(200);

  let id = "";
  await expect(async () => {
    const added = await check();
    expect(added.status()).toBe(200);
    ({ id } = await added.json());
  }).toPass({ timeout: 15_000 });
  expect((await check()).status()).toBe(429);

  await expect
    .poll(async () => (await (await request.get(`/api/system-check/${id}`)).json()).state, { timeout: 15_000 })
    .toBe("completed");
  expect((await request.get("/api/system-check/not-an-id")).status()).toBe(404);
});

test("the web app refuses to start without a variable it needs, and names it", () => {
  const { status, stderr } = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3101"], {
    encoding: "utf8",
    timeout: 20_000,
    env: { ...process.env, AUTH_SECRET: "", INCLUDE_GALLERY: "1", DATABASE_URL: testDatabaseUrl(), APP_URL: "http://localhost:3101" },
  });
  expect(status).toBe(1);
  expect(stderr).toContain("AUTH_SECRET is missing");
});

test.describe("components", () => {
  test.beforeEach(({ page }) => page.goto("/gallery"));

  test("every component passes axe", async ({ page }) => {
    await expectAccessible(page);
  });

  test("a button that is working ignores clicks", async ({ page }) => {
    await page.getByRole("button", { name: "Primary" }).click();
    await page.getByRole("button", { name: "Saving" }).click({ force: true });
    await expect(page.getByText("Clicks: 1")).toBeVisible();
  });

  test("a field announces its hint and its error", async ({ page }) => {
    await expect(page.getByLabel("Annual sales")).toHaveAccessibleDescription("In US dollars");
    await expect(page.getByLabel("Year built")).toHaveAccessibleDescription("Enter a four-digit year");
    await expect(page.getByLabel("Year built")).toHaveAttribute("aria-invalid", "true");
  });

  test("select works by keyboard", async ({ page }) => {
    const select = page.getByRole("combobox", { name: /^State/ });
    await select.press("Enter");
    await expect(page.getByRole("option", { name: "Texas" })).toBeDisabled();
    // The page behind an open list is inert, and the test above already scans it.
    await expectAccessible(page, "[role=listbox]");
    // The list takes the focus a moment after it opens.
    await expect(page.getByRole("option", { name: "Ohio" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    // The highlight moves a moment after the key, too.
    await expect(page.getByRole("option", { name: "Michigan" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(select).toHaveText("Michigan");
    await expect(select).toBeFocused();
  });

  test("tabs work by keyboard and skip a disabled tab", async ({ page }) => {
    await page.getByRole("tab", { name: "Ready to send (2)" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tabpanel")).toHaveText("Nothing is waiting.");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Ready to send (2)" })).toBeFocused();
  });

  for (const [trigger, title] of [
    ["Open dialog", "Send this email?"],
    ["Open side panel", "Application, page 2"],
  ] as const) {
    test(`"${title}" traps focus and gives it back`, async ({ page }) => {
      await page.getByRole("button", { name: trigger }).click();
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await expectAccessible(page);
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("button", { name: trigger })).toBeFocused();
    });
  }
});

test("an unknown address says so and offers a way back", async ({ page, consoleErrors }) => {
  const response = await page.goto("/nowhere");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expectAccessible(page);

  // The browser logs the 404 itself. Nothing else is allowed.
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining("404")]);
});
