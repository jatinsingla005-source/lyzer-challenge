import type { ReactNode } from "react";
import { handoverOf } from "@/domain/handover";
import { draftReferred } from "@/domain/letters";
import { ROLE_NAMES } from "@/domain/people";
import type { FullView, Recommendation } from "@/domain/views";
import type { AuditLine } from "@/server/files/read";
import { Decided } from "../file/decided";
import { ReasonAction } from "../file/forms";
import { WhyHere } from "../file/handover";
import { Section } from "../file/parts";
import { AskAboutReport } from "./ask";
import { DecisionForm } from "./decision-form";
import { Said } from "./rows";

const RECOMMENDED = { quote: "Quote", decline: "Decline", refer: `Refer to a ${ROLE_NAMES.senior_underwriter.toLowerCase()}` } as const;

/** What the agents advise, short enough to leave the decision in view. */
export function Advice({ file, recommendation }: { file: FullView; recommendation: Recommendation }) {
  const { recommendation: advice, condition, reasons } = recommendation;
  return (
    <Section title="Recommendation" id="advice">
      <p className="text-2xl font-semibold">{RECOMMENDED[advice]}</p>
      {condition && <Said file={file} statement={condition} />}
      {advice === "refer" && file.status === "with_senior" && (
        <p className="text-sm">This has been done, so {file.people.senior} decides now. The agent doesn&apos;t say whether to quote or decline.</p>
      )}
      <ul className="grid gap-2 border-t border-line pt-3">
        {reasons.map((reason) => (
          <li key={reason.text}>
            <Said file={file} statement={reason} />
          </li>
        ))}
      </ul>
    </Section>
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

function YourPart({ file, asked, signedBy }: { file: FullView; asked: boolean; signedBy: string }) {
  const { actions, recommendation } = file;
  if (file.status === "decided") return <Decided file={file} signedBy={signedBy} />;
  if (actions.includes("clear_match")) return <Hold file={file} />;
  if (!actions.includes("decline")) return <p>{whereItIs(file, asked)}</p>;
  const unread = (recommendation?.concerns ?? []).filter(({ id, severity }) => severity === "high" && !recommendation!.acknowledged.includes(id));
  return (
    <div className="grid justify-items-start gap-2">
      <div className="w-full">
        <DecisionForm
          file={file}
          actions={actions}
          whyNoQuote={file.whyNoQuote}
          unread={unread.map(({ id }) => id)}
          referral={draftReferred({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
        />
      </div>
      {actions.includes("ask_for_more") && (
        <div className="-ml-4">
          <ReasonAction
            file={file}
            action="ask_for_more"
            field="questions"
            label="Ask for more information"
            title="Ask for more information"
            description="The report goes back to the assistant, who writes to the broker."
            reasonLabel="What do you need to know?"
            submit="Send back"
            variant="quiet"
          />
        </div>
      )}
    </div>
  );
}

/** Everything the person deciding needs, beside the report. */
export function DecisionPanel({ file, record, signedBy, next }: { file: FullView; record: readonly AuditLine[] | null; signedBy: string; next: ReactNode }) {
  const handover = handoverOf(file, record ?? []);
  return (
    <>
      <WhyHere handover={handover} reader={signedBy} />
      {file.recommendation && <Advice file={file} recommendation={file.recommendation} />}
      <YourPart file={file} asked={handover?.kind === "asked"} signedBy={signedBy} />
      <AskAboutReport file={file} signedBy={signedBy} />
      {next}
    </>
  );
}
