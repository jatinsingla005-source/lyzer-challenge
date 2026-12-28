import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton, SkeletonBlock } from "@/components/skeleton";
import { Table, type Column } from "@/components/table";
import { expectNoAxeIssues } from "../../support/axe";

interface File {
  id: string;
  business: string;
  value: string;
}

const columns: Column<File>[] = [
  { key: "business", header: "Business", cell: ({ business }) => business, rowHeader: true },
  { key: "value", header: "Total value", cell: ({ value }) => value, numeric: true },
];
const empty = <EmptyState title="No files yet">Files appear here once an email has been read.</EmptyState>;
const table = { caption: "Files to decide", columns, rowKey: ({ id }: File) => id, empty };

test("Badge: every tone passes axe and has words as well as colour", async () => {
  await render(
    <div>
      <Badge tone="good">Strong fit</Badge>
      <Badge tone="warn">Needs judgment</Badge>
      <Badge tone="bad">Likely decline</Badge>
      <Badge tone="info">Needs referral</Badge>
      <Badge tone="neutral">Closed</Badge>
    </div>,
  );
  await expect.element(page.getByText("Needs judgment")).toBeVisible();
  expect(document.querySelectorAll("svg[aria-hidden='true']")).toHaveLength(5);
  await expectNoAxeIssues();
});

test("Table: files", async () => {
  await render(<Table {...table} rows={[{ id: "1", business: "Kessler Machine Shop", value: "$9,800,000" }]} />);
  await expect.element(page.getByRole("table", { name: "Files to decide" })).toBeVisible();
  await expect.element(page.getByRole("rowheader", { name: "Kessler Machine Shop" })).toBeVisible();
  await expectNoAxeIssues();
});

test("Table: loading keeps the headings and says so", async () => {
  await render(<Table {...table} rows={[]} status="loading" />);
  await expect.element(page.getByRole("columnheader", { name: "Business" })).toBeVisible();
  await expect.element(page.getByRole("status")).toHaveTextContent("Loading files to decide");
  await expectNoAxeIssues();
});

test("Table: empty explains what will appear", async () => {
  await render(<Table {...table} rows={[]} />);
  await expect.element(page.getByText("Files appear here once an email has been read.")).toBeVisible();
  await expectNoAxeIssues();
});

test("Table: error offers a retry", async () => {
  const retry = vi.fn();
  const error = <ErrorState title="The files didn't load" safe="Nothing was changed." onRetry={retry} />;
  await render(<Table {...table} rows={[]} status="error" error={error} />);
  await page.getByRole("button", { name: "Try again" }).click();
  expect(retry).toHaveBeenCalledOnce();
  await expectNoAxeIssues();
});

test("Table: a very long name wraps or scrolls inside the table, never the page", async () => {
  await page.viewport(768, 800);
  await render(<Table {...table} rows={[{ id: "1", business: "Kessler".repeat(60), value: "$9,800,000,000,000" }]} />);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(768);
  await expectNoAxeIssues();
  await page.viewport(1280, 800);
});

test("EmptyState passes axe, with and without an action", async () => {
  await render(
    <div>
      {empty}
      <EmptyState title="No matches" action={<Button variant="secondary">Clear search</Button>}>
        Try a shorter name.
      </EmptyState>
    </div>,
  );
  await expectNoAxeIssues();
});

test("ErrorState announces what happened and what is safe", async () => {
  await render(<ErrorState title="The email wasn't sent" safe="Your draft is saved." onRetry={() => {}} />);
  await expect.element(page.getByRole("alert")).toMatchTextContent(/The email wasn't sent/);
  await expect.element(page.getByRole("alert")).toMatchTextContent(/Your draft is saved\./);
  await expectNoAxeIssues();
});

test("Skeleton is announced once and passes axe", async () => {
  await render(
    <Skeleton label="Loading the file">
      <SkeletonBlock className="h-5 w-60" />
      <SkeletonBlock className="h-5 w-40" />
    </Skeleton>,
  );
  await expect.element(page.getByRole("status")).toHaveTextContent("Loading the file");
  await expectNoAxeIssues();
});
