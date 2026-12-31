import Link from "next/link";
import type { ReactNode } from "react";
import { CHANGES_A_REPORT } from "@/domain/feedback";
import { handoverOf } from "@/domain/handover";
import { factLabel } from "@/domain/labels";
import { draftComplete, draftReminder } from "@/domain/letters";
import { sourceName } from "@/domain/query";
import type { FullView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import type { AuditLine } from "@/server/files/read";
import { Decided } from "../file/decided";
import { ClickAction, EnterFacts, PhoneNote, ReasonAction, SettleFact, SplitFile } from "../file/forms";
import { Asked } from "../file/handover";
import { LetterForm, SendToUnderwriter, SimulateReply } from "../file/letter";
import { RefreshWhilePreparing } from "../file/live";
import { More, Section } from "../file/parts";
import { AskAboutReport } from "./ask";
import { ChangeResult } from "./changes";
import { Advice, whereItIs } from "./decision-panel";
import { RequestChange } from "./request-change";

type Letter = FullView["emails"][number];

function Gap({ file, gap: { kind, text, keys, choices } }: { file: FullView; gap: FullView["gaps"][number] }) {
  const key = keys[0];
  const verb = kind === "missing" ? "Enter it" : "Correct it";
  return (
    <li className="grid justify-items-start gap-2 py-3">
      <span className="wrap-anywhere">{text}</span>
      {key && choices && file.actions.includes("settle_contradiction") && (
        <SettleFact
          file={file}
          factKey={key}
          choices={choices.map(({ value, sources }) => ({ value, from: [...new Set(sources.map((source) => sourceName(source, file.documents)))].join(", ") }))}
        />
      )}
      {key && !choices && file.actions.includes("correct_fact") && (
        <div className="-ml-4">
          <EnterFacts
            file={file}
            keys={keys}
            label={verb}
            title={keys.length === 1 ? factLabel(key) : "Enter the details"}
            name={`${verb}: ${keys.length === 1 ? factLabel(key).toLowerCase() : "the missing details"}`}
          />
        </div>
      )}
    </li>
  );
}

/** What stops the report comes first, each with a way to settle it. Smaller details never do. */
function MissingDetails({ file, children }: { file: FullView; children?: ReactNode }) {
  const { gaps, missing } = file;
  if (!gaps.length && !missing.length) return null;
  return (
    <Section title="Missing details" id="your-missing">
      {gaps.length > 0 && (
        <ul className="divide-y divide-line">
          {gaps.map((gap) => (
            <Gap key={gap.text} file={file} gap={gap} />
          ))}
        </ul>
      )}
      {gaps.length > 0 && missing.length > 0 && <p className="text-sm text-ink-muted">Also missing, but not holding it up:</p>}
      {missing.length > 0 && (
        <ul className="grid list-disc gap-1 pl-5 text-sm">
          {missing.map(({ text }) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {children}
    </Section>
  );
}

const NotSent = () => <p className="text-bad">This email didn&apos;t go out last time. Nothing was lost.</p>;

function Question({ file, letter, primary }: { file: FullView; letter: Letter; primary: boolean }) {
  return (
    <>
      {letter.status === "failed" && <NotSent />}
      <LetterForm
        key={`${letter.id}-${letter.text}`}
        file={file}
        action="send_email"
        input={{ kind: "query" }}
        emailId={letter.id}
        draft={{ subject: letter.subject, text: letter.text }}
        to={file.brokerEmail}
        confirmSender={file.confirmSender}
        primary={primary}
      />
    </>
  );
}

function Failed({ file }: { file: FullView }) {
  return (
    <Section title="Couldn't be prepared" id="failed">
      <p>{file.problem ?? "Something went wrong."} The email and its documents are safe.</p>
      <div className="flex flex-wrap gap-3">
        {file.actions.includes("retry") && <ClickAction file={file} action="retry" label="Try again" pendingLabel="Starting" variant="primary" />}
        {file.actions.includes("prepare_by_hand") && <ClickAction file={file} action="prepare_by_hand" label="Prepare by hand" pendingLabel="Opening" />}
      </div>
    </Section>
  );
}

function Waiting({ file, asked, signedBy }: { file: FullView; asked: Letter | undefined; signedBy: string }) {
  return (
    <Section title="Waiting for the broker" id="waiting">
      <p>
        {asked ? `We asked ${file.brokerContact} on ${formatMoment(asked.at)}.` : `We've asked ${file.brokerContact}.`} The report updates when they reply.
      </p>
      {file.sampleReply ? (
        <SimulateReply fileId={file.id} />
      ) : (
        <p className="text-sm text-ink-muted">
          If you have their answer,{" "}
          <Link href="/submissions/new" className="text-brand underline underline-offset-4">
            upload it as a reply
          </Link>{" "}
          or add a phone note.
        </p>
      )}
      {file.actions.includes("send_email") && (
        <More title="Send a reminder">
          <LetterForm
            file={file}
            action="send_email"
            input={{ kind: "reminder" }}
            draft={draftReminder({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
            to={file.brokerEmail}
            submit="Send reminder"
            primary={false}
          />
        </More>
      )}
    </Section>
  );
}

/** The version on the page stays until the new one is ready. */
function Updating({ file }: { file: FullView }) {
  return (
    <Section title="Being updated" id="updating">
      <RefreshWhilePreparing />
      <p role="status">The agent is working on your change. You can keep reading this version.</p>
      <p className="border-l-2 border-line pl-4 text-sm wrap-anywhere">{file.changes.at(-1)?.text}</p>
    </Section>
  );
}

function Changing({ file }: { file: FullView }) {
  const last = file.changes.at(-1);
  if (!last && !file.actions.includes("request_change")) return null;
  const left = CHANGES_A_REPORT - file.changes.length;
  return (
    <Section title="Something to change?" id="change">
      {last && (
        <div className="grid gap-1 text-sm">
          <p className="border-l-2 border-line pl-4 wrap-anywhere">{last.text}</p>
          <ChangeResult change={last} />
        </div>
      )}
      {file.actions.includes("request_change") &&
        (left > 0 ? (
          <RequestChange key={file.changes.length} file={file} />
        ) : (
          <p className="text-sm text-ink-muted">You&apos;ve asked for {CHANGES_A_REPORT} changes, which is the most for one report.</p>
        ))}
    </Section>
  );
}

function Ready({ file, letter, asked, signedBy }: { file: FullView; letter: Letter | undefined; asked: Letter | undefined; signedBy: string }) {
  if (file.updating) return <Updating file={file} />;
  return (
    <>
      <Section title="Ready to send" id="ready">
        <SendToUnderwriter
          file={file}
          draft={draftComplete({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
          to={file.brokerEmail}
          confirmSender={file.confirmSender}
        />
      </Section>
      <MissingDetails file={file}>
        {asked && !letter && (
          <p className="text-sm text-ink-muted">
            We asked for these on {formatMoment(asked.at)}. You can send the report on without them.
          </p>
        )}
        {letter && file.actions.includes("send_email") && (
          <More title="Ask the broker">
            <Question file={file} letter={letter} primary={false} />
          </More>
        )}
      </MissingDetails>
      {file.recommendation && <Changing file={file} />}
    </>
  );
}

function YourPart({ file, record, signedBy }: { file: FullView; record: readonly AuditLine[]; signedBy: string }) {
  const { status, emails } = file;
  const questions = emails.filter(({ kind }) => kind === "query");
  const letter = questions.findLast(({ status: sending }) => sending === "draft" || sending === "failed");
  const heard = emails.findLast((email) => email.status === "received")?.at ?? "";
  const asked = questions.findLast(({ status: sending, at }) => sending === "sent" && at > heard);
  const handover = handoverOf(file, record);
  switch (status) {
    case "failed":
      return <Failed file={file} />;
    case "needs_information":
      return (
        <>
          {handover?.kind === "asked" && <Asked file={file} handover={handover} letterId={letter?.id} signedBy={signedBy} />}
          <MissingDetails file={file} />
          {letter && (handover?.kind !== "asked" || file.gaps.length > 0) && file.actions.includes("send_email") && (
            <Section title="Ask the broker" id="query">
              <Question file={file} letter={letter} primary />
            </Section>
          )}
        </>
      );
    case "waiting_for_broker":
      return (
        <>
          <Waiting file={file} asked={questions.findLast(({ status: sending }) => sending === "sent")} signedBy={signedBy} />
          <MissingDetails file={file} />
        </>
      );
    case "ready_to_send":
      return <Ready file={file} letter={letter} asked={asked} signedBy={signedBy} />;
    case "decided":
      return <Decided file={file} signedBy={signedBy} />;
    default:
      return <p>{whereItIs(file, false)}</p>;
  }
}

/** Two businesses in one email are two submissions. */
function SeveralBusinesses({ file }: { file: FullView }) {
  const businesses = file.reading?.businesses ?? [];
  if (businesses.length < 2 || !canSplit(file)) return null;
  return (
    <Section title="More than one business" id="businesses">
      <p>These documents name {businesses.join(" and ")}. If they&apos;re separate submissions, split them.</p>
    </Section>
  );
}

const inUse = ({ documents }: FullView) => documents.filter(({ replaced }) => !replaced);
const canSplit = (file: FullView) => file.actions.includes("split_file") && inUse(file).length > 1;

function OtherActions({ file }: { file: FullView }) {
  const note = file.actions.includes("add_note") && file.status !== "closed";
  const close = file.actions.includes("close");
  if (!note && !close && !canSplit(file)) return null;
  return (
    <More title="More">
      <div className="flex flex-wrap gap-3">
        {note && <PhoneNote file={file} />}
        {canSplit(file) && <SplitFile file={file} documents={inUse(file)} />}
        {close && (
          <ReasonAction
            file={file}
            action="close"
            label="Close this file"
            title="Close this file"
            description="Use this when the broker withdraws it. The file stays in the record."
          />
        )}
      </div>
    </More>
  );
}

/** What the assistant does with a report: settle what's missing, have it changed, and send it on. */
export function AssistantPanel({ file, record, signedBy, next }: { file: FullView; record: readonly AuditLine[] | null; signedBy: string; next: ReactNode }) {
  return (
    <>
      <SeveralBusinesses file={file} />
      {file.recommendation && file.status !== "decided" && <Advice file={file} recommendation={file.recommendation} />}
      <YourPart file={file} record={record ?? []} signedBy={signedBy} />
      <AskAboutReport file={file} signedBy={signedBy} />
      {next}
      <OtherActions file={file} />
    </>
  );
}
