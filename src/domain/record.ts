type Details = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown) => (Array.isArray(value) ? value.filter((each) => typeof each === "string") : []);
const KINDS: Record<string, string> = {
  query: "a question",
  reminder: "a reminder",
  complete: "a note that we have everything",
  referred: "a note about the referral",
  decision: "the decision",
};

const TITLES: Record<string, string | ((details: Details) => string)> = {
  "submission.received": "The submission arrived",
  "file.preparing": "Preparation started",
  "file.prepared": "Prepared the file",
  "file.prepared_by_hand": "Chose to prepare the file by hand",
  "file.preparation_failed": "Preparation failed",
  "file.preparation_resumed": "Preparation carried on",
  "file.retried": "Tried preparing again",
  "file.sent_to_underwriter": "Sent the file to an underwriter",
  "file.referred": "Referred the file to a senior underwriter",
  "file.more_requested": "Asked for more information",
  "file.closed": "Closed the file",
  "file.reassigned": "Moved the file to someone else",
  "file.split": "Moved some documents to a submission of their own",
  "fact.corrected": ({ facts }) => (Array.isArray(facts) && facts.length > 1 ? `Entered ${facts.length} details` : "Entered a detail"),
  "contradiction.settled": "Settled a disagreement between documents",
  "note.added": ({ kind }) => (kind === "phone" ? "Added a phone note" : "Added a note"),
  "email.sent": ({ kind }) => `Emailed the broker ${KINDS[text(kind)] ?? ""}`.trim(),
  "email.failed": ({ kind }) => `Couldn't email the broker ${KINDS[text(kind)] ?? ""}. The draft was kept.`,
  "email.reply_received": "The broker replied",
  "email.message_received": "The broker wrote again",
  "email.uploaded": "Uploaded the email",
  "sender.confirmed": "Confirmed who the sender is",
  "decision.recorded": ({ decision }) => (decision === "decline" ? "Declined it" : "Decided to quote"),
  "decision.reopened": "Reopened the decision",
  "concern.acknowledged": "Acknowledged a concern",
  "claimant_names.shown": "Looked at the claimant names",
  "document.opened": ({ name }) => `Opened ${text(name) || "a document"}`,
  "sanctions.cleared": "Cleared a possible sanctions match",
  "sanctions.confirmed": "Confirmed a sanctions match and closed the file",
  "audit.exported": "Exported this record",
  "action.refused": "Tried something that isn't allowed",
  "policy.recorded": "The policy system recorded the decision",
  "policy.on_hold": "The policy system put the decision on hold",
};

/** One event in plain words. A new kind of event still shows up, under its own name. */
export function describeEvent(event: string, details: Details): { title: string; note?: string } {
  const title = TITLES[event];
  const note = text(details.reason) || text(details.questions) || text(details.problem) || list(details.attachments).join(", ") || list(details.documents).join(", ");
  return { title: typeof title === "function" ? title(details) : (title ?? event), ...(note ? { note } : {}) };
}
