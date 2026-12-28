import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Button } from "@/components/button";
import { Input } from "@/components/input";
import { Select } from "@/components/select";
import { Textarea } from "@/components/textarea";
import { expectNoAxeIssues } from "../../support/axe";

const people = [
  { value: "dana", label: "Dana" },
  { value: "ellen", label: "Ellen" },
];

test("Button: every variant and state passes axe", async () => {
  await render(
    <div className="flex gap-2">
      <Button>Record decision</Button>
      <Button variant="secondary">Ask for more</Button>
      <Button variant="quiet">Cancel</Button>
      <Button variant="danger">Decline</Button>
      <Button disabled>Send</Button>
      <Button working="Sending the email">Send</Button>
    </div>,
  );
  await expectNoAxeIssues();
});

test("Button: main buttons are 40px tall", async () => {
  await render(<Button>Record decision</Button>);
  expect(page.getByRole("button").element().getBoundingClientRect().height).toBe(40);
});

test("Button: while working it says so, keeps focus and ignores more clicks", async () => {
  const onClick = vi.fn();
  const screen = await render(<Button onClick={onClick}>Send</Button>);
  await page.getByRole("button", { name: "Send" }).click();
  await screen.rerender(<Button onClick={onClick} working="Sending the email">Send</Button>);
  const button = page.getByRole("button", { name: "Sending the email" });
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(onClick).toHaveBeenCalledTimes(1);
});

test("Button: a working submit button doesn't submit its form again", async () => {
  const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  await render(<form onSubmit={onSubmit}><Button type="submit" working="Saving">Save</Button></form>);
  await page.getByRole("button").click({ force: true });
  expect(onSubmit).not.toHaveBeenCalled();
});

test("Button: keyboard focus shows a visible ring", async () => {
  await render(<Button>Record decision</Button>);
  await userEvent.keyboard("{Tab}");
  const style = getComputedStyle(page.getByRole("button").element());
  expect(style.outlineStyle).toBe("solid");
  expect(style.outlineWidth).toBe("2px");
  expect(style.outlineColor).toBe("rgb(11, 74, 51)");
});

test("Input and Textarea: every state passes axe", async () => {
  await render(
    <div>
      <Input label="Business" />
      <Input label="Total value" hint="In US dollars" defaultValue="9800000" />
      <Input label="Reference" disabled defaultValue="TL-104" />
      <Input label="Broker" error="Enter the broker's name" />
      <Textarea label="Reason" hint="The broker won't see this" />
      <Textarea label="Notes" error="Add a reason" />
      <Textarea label="Old notes" disabled defaultValue="Closed" />
    </div>,
  );
  await expectNoAxeIssues();
});

test.each([
  ["Input", Input],
  ["Textarea", Textarea],
])("%s: the hint and the error are read out with the field", async (_name, Field) => {
  await render(<Field label="Reason" hint="One sentence is enough" error="Add a reason" required />);
  const field = page.getByRole("textbox", { name: "Reason" });
  await expect.element(field).toBeInvalid();
  await expect.element(field).toBeRequired();
  await expect.element(field).toHaveAccessibleDescription("One sentence is enough Add a reason");
});

test("Select: every state passes axe, and nothing is chosen in advance", async () => {
  await render(
    <div>
      <Select label="Underwriter" options={people} />
      <Select label="Assistant" options={people} error="Choose an assistant" />
      <Select label="Lead" options={people} defaultValue="ellen" disabled />
    </div>,
  );
  await expect.element(page.getByRole("combobox", { name: "Underwriter" })).toHaveValue("");
  await expect.element(page.getByRole("combobox", { name: "Assistant" })).toBeInvalid();
  await expectNoAxeIssues();
});

test("Select: works with the keyboard alone", async () => {
  await render(<Select label="Underwriter" options={people} />);
  await userEvent.keyboard("{Tab}E");
  await expect.element(page.getByRole("combobox", { name: "Underwriter" })).toHaveValue("ellen");
});
