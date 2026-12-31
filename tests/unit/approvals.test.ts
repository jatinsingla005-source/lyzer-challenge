import { expect, it } from "vitest";
import { approvalCount, approvalsFor } from "@/domain/approvals";
import type { FileRow } from "@/domain/views";

const row = (status: FileRow["status"], changes: Partial<FileRow> = {}, replyNotSent = false) =>
  ({ id: status, reference: status, status, mine: true, daysOpen: 0, details: { replyNotSent, totalValue: 1 }, ...changes }) as FileRow;

const all = (["received", "preparing", "needs_information", "waiting_for_broker", "ready_to_send", "with_underwriter", "with_senior", "compliance_hold", "failed", "decided", "closed"] as const).map((status) => row(status));

it("the assistant approves the emails that ask for something, and the reports that go on", () => {
  const { emails, reports } = approvalsFor(all);
  expect(emails.map(({ status }) => status)).toEqual(["needs_information"]);
  expect(reports.map(({ status }) => status)).toEqual(["ready_to_send"]);
  expect(approvalCount("assistant", all)).toBe(2);
});

it("puts the case that has been open longest first", () => {
  const files = [row("ready_to_send", { reference: "new" }), row("ready_to_send", { reference: "old", daysOpen: 3 })];
  expect(approvalsFor(files).reports.map(({ reference }) => reference)).toEqual(["old", "new"]);
});

it("the underwriter has the reports to decide, and their own replies that haven't gone", () => {
  const files = [...all, row("decided", { id: "a" }, true), row("decided", { id: "b", mine: false }, true)];
  expect(approvalCount("underwriter", files)).toBe(2);
});

it("nobody else has approvals in this list", () => {
  expect(approvalCount("operations_head", all)).toBe(0);
  expect(approvalCount("senior_underwriter", all)).toBe(0);
});
