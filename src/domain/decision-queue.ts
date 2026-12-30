import { type Group, GROUPS } from "./grouping";
import type { Role } from "./people";
import type { FileRow } from "./views";

export interface DecisionQueue {
  /** In the order to work through them: group, then deadline, then the largest value. */
  toDecide: { group: Group | null; files: FileRow[] }[];
  /** Decided, but the broker hasn't been told. */
  toReply: FileRow[];
  others: FileRow[];
}

/** A value nobody knows yet goes first, because it could be large. */
const size = ({ details }: FileRow) => details?.totalValue ?? Infinity;
const byDeadlineThenSize = (a: FileRow, b: FileRow) =>
  a.deadline.localeCompare(b.deadline) || (size(a) === size(b) ? a.reference.localeCompare(b.reference) : size(b) - size(a));

export function decisionQueue(role: Role, files: readonly FileRow[]): DecisionQueue {
  const waitsFor = role === "senior_underwriter" ? "with_senior" : "with_underwriter";
  const deciding = files.filter(({ status }) => status === waitsFor);
  const toReply = files.filter(({ details, mine }) => mine && details?.replyNotSent);
  return {
    toDecide: [...GROUPS, null]
      .map((group) => ({ group, files: deciding.filter(({ details }) => (details?.group ?? null) === group).sort(byDeadlineThenSize) }))
      .filter((each) => each.files.length > 0),
    toReply,
    others: files.filter((file) => !deciding.includes(file) && !toReply.includes(file)),
  };
}
