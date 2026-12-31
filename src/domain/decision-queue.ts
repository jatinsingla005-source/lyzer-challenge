import { type Group, GROUPS } from "./grouping";
import type { Role } from "./people";
import type { FileRow } from "./views";

export interface DecisionQueue {
  /** In the order to work through them: group, then the longest open, then the largest value. */
  toDecide: { group: Group | null; files: FileRow[] }[];
  /** Decided, but the broker hasn't been told. */
  toReply: FileRow[];
  /** Somebody else has these, and some will come back. */
  elsewhere: FileRow[];
  finished: FileRow[];
  /** Decided by this person, and the broker has written since. */
  wroteAgain: FileRow[];
}

/** A value nobody knows yet goes first, because it could be large. */
const size = ({ details }: FileRow) => details?.totalValue ?? Infinity;
const byAgeThenSize = (a: FileRow, b: FileRow) =>
  b.daysOpen - a.daysOpen || (size(a) === size(b) ? a.reference.localeCompare(b.reference) : size(b) - size(a));

/** The broker knows the decision, or the case was closed. Nothing is left to do. */
export const isFinished = ({ status, details }: FileRow) => status === "closed" || (status === "decided" && !details?.replyNotSent);

export type Outcome = "quoted" | "declined" | "closed" | "hidden";

/** How a finished case ended. "hidden" is a decided case whose details this person may not see. */
export function outcomeOf({ status, details }: FileRow): Outcome {
  if (status === "closed") return "closed";
  if (!details?.decision) return "hidden";
  return details.decision === "quote" ? "quoted" : "declined";
}

export function decisionQueue(role: Role, files: readonly FileRow[]): DecisionQueue {
  const waitsFor = role === "senior_underwriter" ? "with_senior" : "with_underwriter";
  const deciding = files.filter(({ status }) => status === waitsFor);
  const toReply = files.filter(({ details, mine }) => mine && details?.replyNotSent);
  const others = files.filter((file) => !deciding.includes(file) && !toReply.includes(file));
  return {
    toDecide: [...GROUPS, null]
      .map((group) => ({ group, files: deciding.filter(({ details }) => (details?.group ?? null) === group).sort(byAgeThenSize) }))
      .filter((each) => each.files.length > 0),
    toReply,
    elsewhere: others.filter((file) => !isFinished(file)),
    finished: others.filter(isFinished),
    wroteAgain: files.filter(({ details, mine }) => mine && details?.newMessage),
  };
}

export interface QueueSummary {
  waiting: number;
  /** The total insured value of the files to decide, without the ones nobody knows yet. */
  value: number;
  unknownValues: number;
  /** Days since the oldest one was received. Null when nothing waits. */
  longest: number | null;
}

/** What is waiting for this person's decision, in figures. */
export function summaryOf({ toDecide }: Pick<DecisionQueue, "toDecide">): QueueSummary {
  const files = toDecide.flatMap((each) => each.files);
  const values = files.map(({ details }) => details?.totalValue ?? null);
  return {
    waiting: files.length,
    value: values.reduce<number>((total, value) => total + (value ?? 0), 0),
    unknownValues: values.filter((value) => value === null).length,
    longest: files.length ? Math.max(...files.map(({ daysOpen }) => daysOpen)) : null,
  };
}

const COLUMNS = ["quote", "refer", "decline"] as const;

export interface RecommendationColumn {
  /** Null for reports the agents gave no recommendation for. */
  recommendation: (typeof COLUMNS)[number] | null;
  files: FileRow[];
}

/** What waits for a decision, by what the agent recommends. The order within a column stays the queue's. */
export function byRecommendation({ toDecide }: Pick<DecisionQueue, "toDecide">): RecommendationColumn[] {
  const files = toDecide.flatMap((each) => each.files);
  const recommended = (wanted: RecommendationColumn["recommendation"]) => files.filter(({ details }) => (details?.recommends ?? null) === wanted);
  const none = recommended(null);
  return [...COLUMNS.map((recommendation) => ({ recommendation, files: recommended(recommendation) })), ...(none.length ? [{ recommendation: null, files: none }] : [])];
}
