import { decisionQueue } from "./decision-queue";
import type { Role } from "./people";
import type { FileRow } from "./views";

export interface AssistantApprovals {
  /** An email to the broker is written, and waits for a person to send it. */
  emails: FileRow[];
  /** The report is finished, and waits for a person to send it on. */
  reports: FileRow[];
}

export const byLongestOpen = (a: FileRow, b: FileRow) => b.daysOpen - a.daysOpen || a.reference.localeCompare(b.reference);

export function approvalsFor(files: readonly FileRow[]): AssistantApprovals {
  const having = (wanted: FileRow["status"]) => files.filter(({ status }) => status === wanted).sort(byLongestOpen);
  return { emails: having("needs_information"), reports: having("ready_to_send") };
}

/** How many things wait for this person's yes. The menu and the page count the same way. */
export function approvalCount(role: Role, files: readonly FileRow[]): number {
  if (role === "assistant") {
    const { emails, reports } = approvalsFor(files);
    return emails.length + reports.length;
  }
  if (role !== "underwriter") return 0;
  const { toDecide, toReply, wroteAgain } = decisionQueue(role, files);
  return toReply.length + wroteAgain.length + toDecide.reduce((total, { files: each }) => total + each.length, 0);
}
