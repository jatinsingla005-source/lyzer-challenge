import type { Role } from "./people";
import type { Status } from "./statuses";
import type { FileRecord } from "./views";

/** The part of a file that says what people wrote about it. */
export interface HandoverFile {
  status: Status;
  emails: readonly Pick<FileRecord["emails"][number], "id" | "from" | "text" | "at" | "status">[];
  notes: readonly Pick<FileRecord["notes"][number], "id" | "kind" | "by" | "text" | "at">[];
}

/** One line of the record. */
export interface HandoverLine {
  event: string;
  actorName: string;
  at: string;
  details: unknown;
}

export interface Remark {
  by: string;
  at: string;
  text: string;
}
export interface Message {
  id: string;
  from: string;
  at: string;
  text: string;
}

export type Handover =
  | ({ kind: "asked" } & Remark)
  | ({ kind: "referred" } & Remark)
  | { kind: "returned"; question: Remark | null; messages: Message[] }
  | { kind: "wrote_again"; messages: Message[] };

const HOLDERS: Partial<Record<Status, Role>> = {
  needs_information: "assistant",
  waiting_for_broker: "assistant",
  ready_to_send: "assistant",
  failed: "assistant",
  with_underwriter: "underwriter",
  with_senior: "senior_underwriter",
  compliance_hold: "compliance_lead",
};
/** Whose work a file is now. Nobody's while the agents have it, or once it's finished. */
export const holderOf = (status: Status): Role | null => HOLDERS[status] ?? null;

const NEWS_FOR_ASSISTANT: readonly Status[] = ["needs_information", "ready_to_send", "failed", "decided"];
/** Whether reaching this status is news to the assistant, and not something they just did themselves. */
export const isNewsForAssistant = (status: Status) => NEWS_FOR_ASSISTANT.includes(status);

/** What the broker told us after a moment, by email or by phone. */
function toldSince({ emails, notes }: HandoverFile, since: string): Message[] {
  return [
    ...emails.filter(({ status }) => status === "received").map(({ id, from, at, text }) => ({ id, from, at, text })),
    ...notes.filter(({ kind }) => kind === "phone").map(({ id, by, at, text }) => ({ id, from: `Phone note by ${by}`, at, text })),
  ]
    .filter(({ at }) => at > since)
    .sort((a, b) => a.at.localeCompare(b.at));
}

const remark = ({ actorName, at, details }: HandoverLine, field: "questions" | "reason"): Remark => ({
  by: actorName,
  at,
  text: String((details as Record<string, unknown> | null)?.[field] ?? ""),
});

/** Why this file is in front of the person looking at it, when the file itself doesn't say. */
export function handoverOf(file: HandoverFile, record: readonly HandoverLine[]): Handover | null {
  const last = (event: string) => record.findLast((line) => line.event === event);
  const asked = last("file.more_requested");
  const decided = last("decision.recorded");

  if (file.status === "needs_information") {
    return asked && !toldSince(file, asked.at).length ? { kind: "asked", ...remark(asked, "questions") } : null;
  }
  if (file.status === "decided") {
    const messages = decided ? toldSince(file, decided.at) : [];
    return messages.length ? { kind: "wrote_again", messages } : null;
  }
  if (file.status !== "with_underwriter" && file.status !== "with_senior") return null;

  const referred = last("file.referred");
  if (file.status === "with_senior" && referred && referred.at > (decided?.at ?? "")) return { kind: "referred", ...remark(referred, "reason") };

  // When it last left the person deciding it: they asked, they decided, or the broker wrote again.
  const sends = record.filter(({ event }) => event === "file.sent_to_underwriter");
  const left = [(sends.at(-2) ?? sends.at(-1))?.at, asked?.at, decided?.at].filter((at) => at !== undefined).sort().at(-1);
  if (!left) return null;
  const messages = toldSince(file, left);
  return messages.length ? { kind: "returned", question: asked?.at === left ? remark(asked, "questions") : null, messages } : null;
}
