import clsx from "clsx";
import type { ReactNode } from "react";
import { handoverOf } from "@/domain/handover";
import { draftReferred } from "@/domain/letters";
import { ROLE_NAMES } from "@/domain/people";
import type { FullView, Recommendation } from "@/domain/views";
import type { AuditLine } from "@/server/files/read";
import { Decided } from "../file/decided";
import { ReasonAction } from "../file/forms";
import { WhyHere } from "../file/handover";
import { More, Section } from "../file/parts";
import { AskButton } from "./ask";
import { DecisionForm } from "./decision-form";
import { SeriousConcerns, seriousOf } from "./points";
import { Said } from "./rows";
import { SecondCheck } from "./second-check";

const RECOMMENDED = {
  quote: { text: "Quote", color: "text-good" },
  refer: { text: `Refer to a ${ROLE_NAMES.senior_underwriter.toLowerCase()}`, color: "text-warn" },
  decline: { text: "Decline", color: "text-bad" },
} as const;

/** What the agents advise, short enough to leave the decision in view. */
export const Advice = (props: { file: FullView; recommendation: Recommendation }) => (
  <Section title="Recommendation" id="advice">
    <AdviceBody {...props} />
  </Section>
);

function AdviceBody({ file, recommendation }: { file: FullView; recommendation: Recommendation }) {
  const { recommendation: advice, condition, reasons } = recommendation;
  return (
    <>
      <p className={clsx("text-2xl font-semibold", RECOMMENDED[advice].color)}>{RECOMMENDED[advice].text}</p>
      {condition && (
        <div className="grid gap-1">
          <h3 className="text-sm text-ink-muted">Condition</h3>
          <Said file={file} statement={condition} />
        </div>
      )}
      {advice === "refer" && file.status === "with_senior" && (
        <p className="text-sm">This has been done, so {file.people.senior} decides now. The agent doesn&apos;t say whether to quote or decline.</p>
      )}
      <div className="grid gap-1">
        <h3 className="text-sm text-ink-muted">Why</h3>
        <ul className="grid gap-2">
          {reasons.map((reason) => (
            <li key={reason.text}>
              <Said file={file} statement={reason} />
            </li>
          ))}
        </ul>
      </div>
      <SecondCheck file={file} />
    </>
  );
}

function Hold({ file }: { file: FullView }) {
  return (
    <Section title="Possible sanctions match" id="hold">
      <dl className="grid gap-2">
        <div>
          <dt className="text-sm text-ink-muted">In this file</dt>
          <dd className="font-medium wrap-anywhere">{file.insuredName}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">On the sanctions list</dt>
          <dd className="font-medium">{file.heldFor.join(", ")}</dd>
        </div>
      </dl>
      <p className="text-sm">Nobody can decide or email about this until you clear or confirm the match.</p>
      <div className="flex flex-wrap gap-3">
        <ReasonAction
          file={file}
          action="clear_match"
          label="Clear the match"
          title="Clear the match"
          description="Use this when it's a different person or business. The file carries on."
          reasonLabel="How do you know?"
        />
        <ReasonAction
          file={file}
          action="confirm_match"
          label="Confirm the match"
          title="Confirm the match"
          description="This closes the file for good. No email is sent."
          reasonLabel="How do you know?"
        />
      </div>
    </Section>
  );
}

/** Who has the report, for someone who can only read it. */
export function whereItIs({ status, people, closedReason }: FullView, asked: boolean): string | null {
  const assistant = people.assistant ?? "The assistant";
  switch (status) {
    case "needs_information":
      return asked ? `${assistant} is getting the answer to a question.` : `${assistant} is getting the missing details.`;
    case "waiting_for_broker":
      return "We're waiting for the broker to answer.";
    case "ready_to_send":
      return `${assistant} is checking this report before sending it on.`;
    case "failed":
      return `This couldn't be prepared. ${assistant} is sorting it out.`;
    case "compliance_hold":
      return "This is on hold while compliance checks a name.";
    case "with_underwriter":
      return `${people.underwriter ?? "An underwriter"} is deciding this.`;
    case "with_senior":
      return `${people.senior ?? "A senior underwriter"} is deciding this.`;
    case "closed":
      return `This is closed. ${closedReason ?? ""}`.trim();
    default:
      return null;
  }
}

export const isDeciding = ({ status, actions }: FullView) => status !== "decided" && !actions.includes("clear_match") && actions.includes("decline");

/** The three choices, for the person whose turn it is. */
export function Decide({ file, signedBy }: { file: FullView; signedBy: string }) {
  if (!isDeciding(file)) return null;
  const { recommendation } = file;
  const unread = seriousOf(file).filter(({ id }) => !recommendation!.acknowledged.includes(id));
  return (
    <DecisionForm
      file={{ id: file.id, version: file.version }}
      actions={file.actions}
      whyNoQuote={file.whyNoQuote}
      unread={unread.map(({ id }) => id)}
      condition={recommendation?.recommendation === "quote" ? (recommendation.condition?.text ?? "") : ""}
      referral={draftReferred({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
    />
  );
}

/** What the agent advises and why, and the two ways to find out more. */
export function DecisionPanel({ file, record, signedBy, next }: { file: FullView; record: readonly AuditLine[] | null; signedBy: string; next: ReactNode }) {
  const handover = handoverOf(file, record ?? []);
  const why = <WhyHere handover={handover} reader={signedBy} />;
  const advice = file.recommendation && <Advice file={file} recommendation={file.recommendation} />;
  const questions = (
    <div className="grid gap-2 empty:hidden">
      <AskButton file={file} signedBy={signedBy} />
      {file.actions.includes("ask_for_more") && (
        <ReasonAction
          file={file}
          action="ask_for_more"
          field="questions"
          label="Ask for more information"
          title="Ask for more information"
          description="The report goes back to the assistant, who writes to the broker."
          reasonLabel="What do you need to know?"
          submit="Send back"
        />
      )}
    </div>
  );
  if (isDeciding(file)) {
    return (
      <>
        {why}
        <SeriousConcerns file={file} />
        {advice}
        {questions}
        {next}
      </>
    );
  }
  return (
    <>
      {why}
      {file.status === "decided" ? <Decided file={file} signedBy={signedBy} /> : file.actions.includes("clear_match") ? <Hold file={file} /> : <p>{whereItIs(file, handover?.kind === "asked")}</p>}
      {next}
      {file.status === "decided" && file.recommendation ? (
        <More title="What the agent recommended">
          <AdviceBody file={file} recommendation={file.recommendation} />
        </More>
      ) : (
        advice
      )}
      {questions}
    </>
  );
}
