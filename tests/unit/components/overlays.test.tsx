import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { SidePanel } from "@/components/side-panel";
import { Tabs } from "@/components/tabs";
import { expectNoAxeIssues } from "../../support/axe";

test.each([
  ["Dialog", Dialog],
  ["SidePanel", SidePanel],
])("%s: passes axe, and Escape closes it and returns focus", async (_name, Overlay) => {
  await render(
    <Overlay
      trigger={<Button>Open</Button>}
      title="Return this file"
      description="The assistant will see your reason."
      footer={<Button>Return file</Button>}
    >
      <p>Kessler Machine Shop</p>
    </Overlay>,
  );
  await expectNoAxeIssues();
  await page.getByRole("button", { name: "Open" }).click();

  const dialog = page.getByRole("dialog", { name: "Return this file" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog).toHaveAccessibleDescription("The assistant will see your reason.");
  await expectNoAxeIssues();

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Open" })).toHaveFocus();
});

test("Dialog: the close button is named and at least 24px", async () => {
  await render(
    <Dialog defaultOpen title="Return this file">
      <p>Kessler Machine Shop</p>
    </Dialog>,
  );
  const close = page.getByRole("button", { name: "Close" });
  const { width, height } = close.element().getBoundingClientRect();
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
  await close.click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("Tabs: pass axe and move with the arrow keys", async () => {
  await render(
    <Tabs
      label="Queue"
      items={[
        { value: "needs", label: "Needs information", count: 3, content: "Three files" },
        { value: "ready", label: "Ready to send", content: "No files" },
        { value: "other", label: "Other emails", content: "None", disabled: true },
      ]}
    />,
  );
  await expectNoAxeIssues();
  await userEvent.keyboard("{Tab}{ArrowRight}");
  await expect.element(page.getByRole("tab", { name: "Ready to send" })).toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByRole("tabpanel")).toHaveTextContent("No files");
  await expectNoAxeIssues();
});
