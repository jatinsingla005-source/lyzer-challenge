import axe from "axe-core";
import { expect } from "vitest";

/** Checks everything on the page, including menus and dialogs that open outside the component. */
export async function expectNoAxeIssues(): Promise<void> {
  const { violations } = await axe.run(document.body, {
    // These judge a whole page. The browser tests check them on real pages.
    rules: { region: { enabled: false }, "page-has-heading-one": { enabled: false } },
  });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(", ")}`)).toEqual([]);
}
