import { draftDecision } from "@/domain/letters";
import type { FullView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import { Badge } from "../ui/badge";
import { ReasonAction } from "./forms";
import { LetterForm } from "./letter";
import { Section } from "./parts";

/** The decision, and what's left to do about it. Only the person who may send the reply gets the email. */
export function Decided({ file, signedBy }: { file: FullView; signedBy: string }) {
  const decision = file.decisions.findLast(({ current }) => current);
  if (!decision) return null;
  const letter = file.emails.findLast(({ decisionId, status }) => decisionId === decision.id && status !== "sent");
  const written = draftDecision(decision.kind, decision.conditions, { contact: file.brokerContact, insured: file.insuredName, signedBy });
  return (
    <div className="grid gap-6">
      <Section title={decision.kind === "quote" ? "Decision: Quote" : "Decision: Decline"} id="decided">
        <p className="text-sm whitespace-pre-line wrap-anywhere">{decision.reason}</p>
        {decision.conditions && <p className="text-sm wrap-anywhere">Conditions: {decision.conditions}</p>}
        <p className="text-sm text-ink-muted">
          {decision.by}, {formatMoment(decision.at)}
        </p>
        {file.policy === "pending" && <p className="text-sm">The policy system hasn&apos;t confirmed this yet. We keep trying.</p>}
        {file.policy === "recorded" && <p className="text-sm">Recorded in the policy system.</p>}
        {file.policy === "on_hold" && <p className="text-sm">The policy system put this on hold.</p>}
        {file.replyNotSent ? <Badge tone="warn">Reply not sent</Badge> : <Badge tone="good">The broker has been told</Badge>}
      </Section>
      {file.replyNotSent && file.actions.includes("send_decision_email") && (
        <Section title="Tell the broker" id="reply">
          {letter?.status === "failed" && <p className="text-bad">This email didn&apos;t go out last time. Nothing was lost.</p>}
          <p className="text-sm text-ink-muted">Nothing goes out until you send it.</p>
          <LetterForm
            key={decision.id}
            file={file}
            action="send_decision_email"
            emailId={letter?.id}
            draft={letter ? { subject: letter.subject, text: letter.text } : written}
            to={file.brokerEmail}
          />
        </Section>
      )}
      {file.actions.includes("reopen") && (
        <div>
          <ReasonAction
            file={file}
            action="reopen"
            label="Reopen this decision"
            title="Reopen this decision"
            description="The first decision stays in the record, and you can then record a new one."
          />
        </div>
      )}
    </div>
  );
}
