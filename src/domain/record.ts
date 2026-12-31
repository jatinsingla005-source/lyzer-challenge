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

const ADVISED: Record<string, string> = {
  quote: "Recommended quoting",
  decline: "Recommended declining",
  refer: "Recommended referring it to a senior underwriter",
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
  "recommendation.written": ({ recommendation }) => ADVISED[text(recommendation)] ?? "Wrote a recommendation",
  "report.change_requested": "Asked the agents to change the report",
  "report.updated": "Updated the report",
  "report.update_failed": "Couldn't update the report",
  "question.asked": "Asked about the report",
  "question.answered": "Answered a question about the report",
  "question.failed": "Couldn't answer a question about the report",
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

const statement = (value: unknown) => {
  const { title, text: sentence } = (value ?? {}) as Details;
  return [text(title), text(sentence)].filter(Boolean).join(": ");
};
const textsOf = (value: unknown) => (Array.isArray(value) ? value.map(statement).filter(Boolean) : []);

function secondCheck(value: unknown): string {
  const { status, points } = (value ?? {}) as Details;
  if (status === "agreed") return "A second AI agent checked this and agreed.";
  if (status !== "disagreed") return "This wasn't double-checked.";
  const open = Array.isArray(points) ? points.filter((point) => (point as Details | null)?.agrees === false) : [];
  return `A second AI agent disagreed: ${textsOf(open).join(" ")}`;
}

/** What someone reading the record needs besides the title. */
function linesFor(event: string, details: Details): string[] {
  if (event === "recommendation.written" || event === "report.updated") {
    const listed = (heading: string, points: string[]) => (points.length ? [heading, ...points.map((point) => `- ${point}`)] : []);
    const answers = Array.isArray(details.answers) ? details.answers.map((each) => `${text((each as Details).asked)}: ${text((each as Details).why)}`) : [];
    return [
      ...listed("What was asked for:", answers),
      text(details.finding),
      ...listed("Why:", textsOf(details.reasons)),
      ...[statement(details.condition)].filter(Boolean).map((condition) => `Condition: ${condition}`),
      ...listed("Strengths:", textsOf(details.strengths)),
      ...listed("To look at:", textsOf(details.concerns)),
      statement(details.claimsPattern),
      statement(details.disaster),
      secondCheck(details.checker),
    ];
  }
  const conditions = text(details.conditions);
  return [
    text(details.question),
    text(details.reason) || text(details.answer) || text(details.questions) || text(details.feedback) || text(details.problem) || list(details.attachments).join(", ") || list(details.documents).join(", "),
    conditions && `Conditions: ${conditions}`,
    // A reason we filled in says so already.
    details.differsFromAgent === true && details.automatic !== true ? "This differs from what the AI recommended." : "",
  ];
}

/** One event in plain words. A new kind of event still shows up, under its own name. */
export function describeEvent(event: string, details: Details): { title: string; note?: string } {
  const title = TITLES[event];
  const note = linesFor(event, details).filter(Boolean).join("\n");
  return { title: typeof title === "function" ? title(details) : (title ?? event), ...(note ? { note } : {}) };
}
