import type { Handover, Message } from "@/domain/handover";
import { draftQuestion } from "@/domain/letters";
import type { FullView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import { PhoneNote } from "./forms";
import { LetterForm } from "./letter";
import { Section } from "./parts";

function Said({ title, at, text }: { title: string; at: string; text: string }) {
  return (
    <div className="grid gap-1 border-l-2 border-line pl-4">
      <p className="text-sm text-ink-muted">
        {title}, {formatMoment(at)}
      </p>
      <p className="max-w-prose whitespace-pre-line wrap-anywhere">{text}</p>
    </div>
  );
}

const Messages = ({ messages }: { messages: readonly Message[] }) => messages.map(({ id, from, at, text }) => <Said key={id} title={from} at={at} text={text} />);

/** The underwriter's question, with an email to the broker that already asks it. */
export function Asked({
  file,
  handover: { by, at, text },
  written,
  signedBy,
}: {
  file: FullView;
  handover: Extract<Handover, { kind: "asked" }>;
  /** There's already an unsent email to the broker on the file. */
  written: boolean;
  signedBy: string;
}) {
  return (
    <>
      <Section title={`${by} needs more before deciding`} id="asked">
        <Said title={by} at={at} text={text} />
        {file.actions.includes("add_note") && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p>If you already have the answer, add it as a phone note. Otherwise, ask the broker.</p>
            <PhoneNote file={file} />
          </div>
        )}
      </Section>
      {!written && file.actions.includes("send_email") && (
        <Section title="Ask the broker" id="query">
          <p className="text-sm text-ink-muted">The question is in {by}&apos;s own words. Check they suit the broker before you send it.</p>
          <LetterForm
            key={at}
            file={file}
            action="send_email"
            input={{ kind: "query" }}
            draft={draftQuestion(text, { contact: file.brokerContact, insured: file.insuredName, signedBy })}
            to={file.brokerEmail}
            confirmSender={file.confirmSender}
          />
        </Section>
      )}
    </>
  );
}

/** Why a file is on a decider's screen, when there's more to it than a new submission. */
export function WhyHere({ handover, reader }: { handover: Handover | null; reader: string }) {
  if (!handover || handover.kind === "asked") return null;
  if (handover.kind === "referred") {
    return (
      <Section title={`${handover.by} referred this`} id="handover">
        <Said title={handover.by} at={handover.at} text={handover.text} />
      </Section>
    );
  }
  if (handover.kind === "wrote_again") {
    return (
      <Section title="New message since the decision" id="handover">
        <Messages messages={handover.messages} />
        <p className="text-sm text-ink-muted">The decision hasn&apos;t changed. Reopen it if this makes a difference.</p>
      </Section>
    );
  }
  const asker = handover.question && (handover.question.by === reader ? "your" : `${handover.question.by}'s`);
  return (
    <Section title={asker ? `The answer to ${asker} question` : "New since this was last here"} id="handover">
      {handover.question && <Said title={`${handover.question.by} asked`} at={handover.question.at} text={handover.question.text} />}
      <Messages messages={handover.messages} />
    </Section>
  );
}
