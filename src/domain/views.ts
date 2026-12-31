import type { IsoDate } from "./dates";
import type { Fact } from "./facts";
import type { ReportChange } from "./feedback";
import type { AskedQuestion } from "./questions";
import type { Gap } from "./gaps";
import type { MissingDetail } from "./missing-details";
import type { Group } from "./grouping";
import type { Person } from "./people";
import { type Action, can, FILE_ACTIONS, type FileAccess, visibilityOf } from "./permissions";
import type { RuleResult } from "./rules";
import type { SimilarCase } from "./similar-cases";
import { STATUS_NAMES, type Status } from "./statuses";

export interface AssignedPeople {
  assistant: string | null;
  underwriter: string | null;
  senior: string | null;
}

export interface Concern {
  id: string;
  severity: "high" | "medium" | "low";
  /** Reports made before this was added have none. */
  title?: string;
  text: string;
  sources: string[];
}

/** One sentence an agent wrote, and what it rests on. */
export interface Statement {
  text: string;
  sources: string[];
}

/** Something the Checker raised about the Analyst's draft. */
export interface CheckedPoint {
  text: string;
  /** True once the final recommendation dealt with it. */
  agrees: boolean;
  /** What the Analyst said back. */
  answer?: string;
}

export interface Recommendation {
  id: string;
  finding: string;
  recommendation: "quote" | "decline" | "refer";
  /** What the agent would ask for before cover starts. */
  condition: Statement | null;
  reasons: Statement[];
  /** Null in a report made before the agents wrote these. */
  strengths: Statement[] | null;
  concerns: Concern[];
  claimsPattern: Statement | null;
  disaster: Statement | null;
  checker: { status: "agreed" | "disagreed" | "not_checked"; points: CheckedPoint[] };
  acknowledged: string[];
}

export interface Activity {
  id: string;
  agent: string;
  title: string;
  at: string;
  /** Tool calls and their results. Only the compliance lead sees these. */
  details: unknown;
}

export interface RuleView extends RuleResult {
  title: string;
  explanation: string;
}

/** What the Reader noticed, apart from the facts themselves. */
export interface ReadingView {
  /** When this reading was recorded, for the demo's own files. Null for a live run. */
  recordedAt: string | null;
  unclear: { source: string; text: string }[];
  /** Text in a document that tried to tell the AI what to do. */
  instructions: { source: string; text: string }[];
  /** More than one means the email may hold two submissions. */
  businesses: string[];
}

/** Everything the server knows about a file. It never leaves the server in this shape. */
export interface FileRecord {
  id: string;
  version: number;
  reference: string;
  access: FileAccess;
  people: AssignedPeople;
  receivedAt: string;
  /** The day it arrived, where the team works. Ages and years are counted from here, so a finished report never changes. */
  asOf: IsoDate;
  deadline: IsoDate;
  urgent: boolean;
  /** The day it reached us, where the team works. */
  receivedOn: IsoDate;
  daysOpen: number;
  insuredName: string;
  brokerFirm: string;
  brokerContact: string;
  brokerEmail: string;
  /** The sender's firm isn't on our list and nobody has written back yet, so a person confirms who they are first. */
  confirmSender: boolean;
  coverStart: IsoDate | null;
  group: Group | null;
  guideVersion: number | null;
  byHand: boolean;
  /** Why the latest preparation failed. */
  problem: string | null;
  facts: Fact[];
  gaps: Gap[];
  /** Smaller details the report is made without. With any of these, it's an incomplete report. */
  missing: MissingDetail[];
  rules: RuleView[];
  /** The names on the sanctions list that a file on hold may match. */
  heldFor: string[];
  reading: ReadingView | null;
  /** The number is what a source such as "D2-P1-L14" refers to. */
  documents: { id: string; number: number; name: string; type: string; replaced: boolean; problem: string | null; notes: string[] }[];
  /** `source` is what sources call it, such as "E1". Emails we sent aren't sources. */
  emails: { id: string; source: string | null; kind: string; status: string; from: string; subject: string; text: string; at: string; decisionId: string | null }[];
  notes: { id: string; source: string | null; kind: string; text: string; by: string; at: string }[];
  /** The demo can stand in for the broker and reply to our question. */
  sampleReply: boolean;
  resolutions: { factKey: string; value: string | number; source: string; reason: string; by: string | null; at: string }[];
  decisions: {
    id: string;
    version: number;
    kind: "quote" | "decline";
    reason: string;
    conditions: string | null;
    by: string;
    at: string;
    current: boolean;
    differsFromAgent: boolean | null;
  }[];
  recommendation: Recommendation | null;
  /** What the assistant asked the agents to change in this report, oldest first. */
  changes: ReportChange[];
  /** What the reader has asked about this report, oldest first. */
  questions: AskedQuestion[];
  /** Why nobody can ask anything at the moment. */
  whyNoAsk: string | null;
  /** The closest past decisions, worked out again each time the file is opened. */
  similarCases: SimilarCase[];
  activity: Activity[];
  policy: "none" | "pending" | "recorded" | "on_hold";
  closedReason: string | null;
}

export interface StatusView {
  level: "status";
  id: string;
  version: number;
  reference: string;
  status: Status;
  statusName: string;
  people: AssignedPeople;
  receivedAt: string;
  deadline: IsoDate;
  urgent: boolean;
  /** The day it reached us, where the team works. */
  receivedOn: IsoDate;
  daysOpen: number;
  /** Left out for roles that can't see business details. */
  insuredName?: string;
  actions: Action[];
}

export type FullView = Omit<StatusView, "level" | "insuredName"> &
  Omit<FileRecord, "access" | "activity"> & {
    level: "full";
    totalValue: number | null;
    activity: (Omit<Activity, "details"> & { details?: unknown })[];
    replyNotSent: boolean;
    /** The agents are working on a change. The version shown stays until they finish. */
    updating: boolean;
    /** Why this underwriter can't quote, when they can't. */
    whyNoQuote: string | null;
  };

export type FileView = StatusView | FullView;

const CLAIMANT = /^history\.claims\.(\d+)\.claimant$/;
export const isClaimantKey = (key: string) => CLAIMANT.test(key);
export const claimantMask = (key: string) => `Claimant ${CLAIMANT.exec(key)![1]}`;

/** Every claimant name in a file, longest first, with the mask that stands in for it. */
export const claimantNames = (facts: readonly Fact[]): [name: string, mask: string][] =>
  facts
    .filter(({ key }) => isClaimantKey(key))
    .flatMap(({ key, values }) => values.map(({ value }): [string, string] => [String(value), claimantMask(key)]))
    .filter(([name]) => name.length > 0)
    .sort(([a], [b]) => b.length - a.length);

export function maskNames(text: string, names: readonly [name: string, mask: string][]): string {
  return names.reduce((masked, [name, mask]) => {
    const pattern = name.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    // "R Kessler" is also in "for Kessler Machine Shop", so an initial has to start a word.
    const start = /^\p{L}(?!\p{L})/u.test(name.trim()) ? "(?<![\\p{L}\\p{N}])" : "";
    return masked.replace(new RegExp(start + pattern, "giu"), mask);
  }, text);
}

/** Masks every string inside a value, however deeply it's nested. */
export function maskAll<T>(value: T, names: readonly [string, string][]): T {
  if (names.length === 0) return value;
  if (typeof value === "string") return maskNames(value, names) as T;
  if (Array.isArray(value)) return value.map((each) => maskAll(each, names)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, maskAll(each, names)])) as T;
  }
  return value;
}

export const actionsFor = (person: Person, file: FileAccess): Action[] =>
  FILE_ACTIONS.filter((action) => can(person, action, file).allowed === true);

/**
 * What one person may see of a file, or null when they may not see it at all. Claimant names
 * are always masked here. Showing one is a separate, recorded request.
 */
export function viewFor(person: Person, record: FileRecord): FileView | null {
  const { access } = record;
  const visibility = visibilityOf(person, access);
  if (visibility === "none" || visibility === "count") return null;

  const base = {
    id: record.id,
    version: record.version,
    reference: record.reference,
    status: access.status,
    statusName: STATUS_NAMES[access.status],
    people: record.people,
    receivedAt: record.receivedAt,
    deadline: record.deadline,
    urgent: record.urgent,
    receivedOn: record.receivedOn,
    daysOpen: record.daysOpen,
    actions: actionsFor(person, access),
  };
  if (visibility === "status") {
    return { level: "status", ...base, ...(person.role === "operations_head" ? {} : { insuredName: record.insuredName }) };
  }

  const { activity } = record;
  const deciding = base.actions.includes("decline");
  const quote = can(person, "quote", access);
  const details: Omit<FileRecord, "access" | "activity"> & Partial<Pick<FileRecord, "access" | "activity">> = { ...record };
  delete details.access;
  delete details.activity;
  const seesTools = person.role === "compliance_lead";
  return {
    ...maskAll(details, claimantNames(record.facts)),
    ...base,
    level: "full",
    totalValue: access.totalValue,
    activity: maskAll(
      activity.map(({ details: tools, ...step }) => (seesTools ? { ...step, details: tools } : step)),
      claimantNames(record.facts),
    ),
    replyNotSent: access.status === "decided" && !access.replySent,
    updating: access.updating,
    whyNoQuote: deciding && quote.allowed === false ? quote.message : null,
  };
}

/** One line in the queue, with everything the server knows. */
export interface FileSummary {
  id: string;
  reference: string;
  access: FileAccess;
  people: AssignedPeople;
  insuredName: string;
  brokerFirm: string;
  receivedAt: string;
  /** The day it reached us, where the team works. */
  receivedOn: IsoDate;
  daysOpen: number;
  /** Working days the file has been in its current status. */
  waitingDays: number;
  group: Group | null;
  /** It reached this status after the viewer last had it open. */
  isNew: boolean;
  policy: FileRecord["policy"];
  closedReason: string | null;
  /** The names of the checks it didn't pass. */
  standsOut: string[];
  recommends: Recommendation["recommendation"] | null;
  /** The current decision. */
  decision: "quote" | "decline" | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** When the broker was told the current decision. */
  repliedAt: string | null;
  /** The broker has written since the decision, and the viewer hasn't opened the file since then. */
  newMessage: boolean;
  /** Who the assistant should answer first: the broker has replied, or the underwriter has asked. */
  news: "replied" | "asked" | null;
  /** The first thing that's missing, in words. */
  firstGap: string | null;
}

export type FileRow = Pick<FileSummary, "id" | "reference" | "people" | "receivedAt" | "receivedOn" | "daysOpen" | "waitingDays" | "isNew"> & {
  status: Status;
  statusName: string;
  mine: boolean;
  insuredName?: string;
  /** Only for people who can see the whole file. */
  details?: Pick<FileSummary, "brokerFirm" | "group" | "policy" | "closedReason" | "standsOut" | "recommends" | "decision" | "decidedBy" | "decidedAt" | "repliedAt" | "newMessage" | "news" | "firstGap"> & {
    totalValue: number | null;
    replyNotSent: boolean;
  };
};

export interface Queue {
  files: FileRow[];
  /** Files that count towards the total but can't be opened by this person. */
  notShown: number;
}

export function queueFor(person: Person, files: readonly FileSummary[]): Queue {
  const rows: FileRow[] = [];
  let notShown = 0;
  for (const file of files) {
    const visibility = visibilityOf(person, file.access);
    if (visibility === "count") notShown += 1;
    if (visibility === "none" || visibility === "count") continue;
    const { assigned, status } = file.access;
    rows.push({
      id: file.id,
      reference: file.reference,
      people: file.people,
      receivedAt: file.receivedAt,
      receivedOn: file.receivedOn,
      daysOpen: file.daysOpen,
      waitingDays: file.waitingDays,
      isNew: file.isNew,
      status,
      statusName: STATUS_NAMES[status],
      mine: [assigned.assistant, assigned.underwriter, assigned.senior].includes(person.id),
      ...(person.role === "operations_head" ? {} : { insuredName: file.insuredName }),
      ...(visibility === "full"
        ? {
            details: {
              brokerFirm: file.brokerFirm,
              group: file.group,
              policy: file.policy,
              closedReason: file.closedReason,
              standsOut: file.standsOut,
              recommends: file.recommends,
              decision: file.decision,
              decidedBy: file.decidedBy,
              decidedAt: file.decidedAt,
              repliedAt: file.repliedAt,
              newMessage: file.newMessage,
              news: file.news,
              firstGap: file.firstGap,
              totalValue: file.access.totalValue,
              replyNotSent: status === "decided" && !file.access.replySent,
            },
          }
        : {}),
    });
  }
  return { files: rows, notShown };
}
