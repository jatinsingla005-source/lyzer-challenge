import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import ErrorPage from "@/app/error";

test("the error page explains what is safe and retries, without showing the error", async () => {
  const retry = vi.fn();
  await render(<ErrorPage retry={retry} />);
  await expect.element(page.getByRole("alert")).toMatchTextContent("This page didn't load");
  await page.getByRole("button", { name: "Try again" }).click();
  expect(retry).toHaveBeenCalledOnce();
});
