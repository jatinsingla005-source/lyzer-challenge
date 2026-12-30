import { factLabel } from "@/domain/labels";
import { draftComplete, draftReminder } from "@/domain/letters";
import { sourceName } from "@/domain/query";
import type { FullView } from "@/domain/views";
import type { AuditLine } from "@/server/files/read";
import { Badge } from "../ui/badge";
import { ErrorState, Loading, Skeleton } from "../ui/states";
import { AgentActivity, latestStep, Progress } from "./advice";
import { ClickAction, EnterFacts, ReasonAction, SettleFact, SplitFile } from "./forms";
import { LetterForm, SendToUnderwriter, SimulateReply } from "./letter";
import { RefreshWhilePreparing } from "./live";
import { Conversation, Documents, Facts, FileHeader, HowPrepared, More, Noticed, Section, Timeline } from "./parts";

const GAP_NAMES = { missing: "Missing", disagree: "Doesn't match", out_of_date: "Out of date", unreadable: "Can't be read" } as const;

function Gaps({ file }: { file: FullView }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {file.gaps.map((gap) => {
        const { kind, text, keys, choices } = gap;
        const key = keys[0];
        return (
          <li key={text} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <Badge tone={kind === "unreadable" ? "bad" : "warn"}>{GAP_NAMES[kind]}</Badge>
            <span className="min-w-0 flex-1 basis-60">{text}</span>
            {key && choices && file.actions.includes("settle_contradiction") && (
              <SettleFact
                file={file}
                factKey={key}
                choices={choices.map(({ value, sources }) => ({
                  value,
                  from: [...new Set(sources.map((source) => sourceName(source, file.documents)))].join(", "),
                }))}
              />
            )}
            {key && !choices && file.actions.includes("correct_fact") && (
              <EnterFacts
                file={file}
                keys={keys}
                label={kind === "missing" ? "Enter it" : "Correct it"}
                title={keys.length === 1 ? factLabel(key) : "Enter the details"}
                name={`${kind === "missing" ? "Enter it" : "Correct it"}: ${keys.length === 1 ? factLabel(key).toLowerCase() : "the missing details"}`}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What this person should do next, in one place at the top. */
function NextStep({ file, signedBy }: { file: FullView; signedBy: string }) {
  const { status, actions } = file;
  if (status === "received" || status === "preparing") {
    return (
      <div className="grid gap-4">
        <RefreshWhilePreparing />
        <Loading label="Reading the documents and running the checks">
          <div className="grid max-w-prose gap-3">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} />
            ))}
          </div>
        </Loading>
        <p>
          Reading the documents and running the checks. This usually takes one to three minutes, and the page updates by itself.
          {latestStep(file) && ` Latest step: ${latestStep(file)}.`}
        </p>
      </div>
    );
  }
  if (status === "failed") {
    return (
      <ErrorState
        title="This file couldn't be prepared"
        action={
          <div className="flex flex-wrap gap-3">
            {actions.includes("retry") && <ClickAction file={file} action="retry" label="Try again" pendingLabel="Starting" variant="primary" />}
            {actions.includes("prepare_by_hand") && <ClickAction file={file} action="prepare_by_hand" label="Prepare by hand" pendingLabel="Opening" />}
          </div>
        }
      >
        <p>{file.problem ?? "Something went wrong."} The email and its documents are safe.</p>
      </ErrorState>
    );
  }

  const letter = file.emails.findLast(({ kind, status: sending }) => kind === "query" && (sending === "draft" || sending === "failed"));
  return (
    <div className="grid gap-8">
      {file.gaps.length > 0 && (
        <Section title={file.gaps.length === 1 ? "One thing to sort out" : `${file.gaps.length} things to sort out`} id="gaps">
          <Gaps file={file} />
        </Section>
      )}
      {status === "waiting_for_broker" && (
        <Section title="Waiting for the broker" id="waiting">
          <p>We&apos;ve asked {file.brokerContact}. The file is read again as soon as a reply arrives.</p>
          {file.sampleReply && <SimulateReply fileId={file.id} />}
          {actions.includes("send_email") && (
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
      )}
      {status === "needs_information" && letter && actions.includes("send_email") && (
        <Section title="Ask the broker" id="query">
          {letter.status === "failed" && <p className="text-bad">This email didn&apos;t go out last time. Nothing was lost.</p>}
          <LetterForm
            key={`${letter.id}-${letter.text}`}
            file={file}
            action="send_email"
            input={{ kind: "query" }}
            emailId={letter.id}
            draft={{ subject: letter.subject, text: letter.text }}
            to={file.brokerEmail}
            confirmSender={file.confirmSender}
          />
        </Section>
      )}
      {status === "ready_to_send" && (
        <Section title="Ready to send" id="ready">
          <p>
            {file.group === "likely_decline"
              ? "This looks outside what we cover, so it can go to an underwriter now. There's no need to chase missing details."
              : "Everything the underwriter needs is here."}
          </p>
          <SendToUnderwriter
            file={file}
            draft={draftComplete({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
            to={file.brokerEmail}
            confirmSender={file.confirmSender}
          />
        </Section>
      )}
    </div>
  );
}

const canSplit = ({ actions, documents }: FullView) => actions.includes("split_file") && documents.filter(({ replaced }) => !replaced).length > 1;

export function PrepareFile({ file, record, signedBy }: { file: FullView; record: readonly AuditLine[] | null; signedBy: string }) {
  const businesses = file.reading?.businesses ?? [];
  const working = file.status === "received" || file.status === "preparing";
  return (
    <div className="grid gap-8">
      <FileHeader file={file} line={file.brokerFirm} />
      <Progress file={file} />
      <HowPrepared file={file} />
      {file.status === "closed" && <p>This file is closed. {file.closedReason}</p>}
      {businesses.length > 1 && canSplit(file) && (
        <div className="grid justify-items-start gap-3 rounded border border-warn bg-warn-soft p-4">
          <p>These documents name more than one business: {businesses.join(", ")}. If they&apos;re separate submissions, split them.</p>
          <SplitFile file={file} documents={file.documents.filter(({ replaced }) => !replaced)} />
        </div>
      )}
      <NextStep file={file} signedBy={signedBy} />
      {!working && (
        <>
          <Noticed file={file} />
          <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
            <Section title="What we found" id="facts">
              <Facts file={file} />
            </Section>
            <Section title="Documents" id="documents">
              <Documents file={file} />
            </Section>
          </div>
        </>
      )}
      <div className="border-b border-line">
        <More title="Emails and notes">
          <Conversation file={file} />
          <div className="flex flex-wrap gap-3">
            {file.actions.includes("add_note") && (
              <ReasonAction
                file={file}
                action="add_note"
                input={{ kind: "phone" }}
                field="text"
                label="Add a phone note"
                title="Add a phone note"
                description="Write what the broker told you. The file is read again with it, and facts from it are marked as a phone note."
                reasonLabel="What did they say?"
                submit="Save note"
              />
            )}
          </div>
        </More>
        <More title="Activity">
          <AgentActivity file={file} />
        </More>
        {record && (
          <More title="The record">
            <Timeline lines={record} />
          </More>
        )}
        {(file.actions.includes("close") || canSplit(file)) && (
          <More title="Other actions">
            <div className="flex flex-wrap gap-3">
              {canSplit(file) && <SplitFile file={file} documents={file.documents.filter(({ replaced }) => !replaced)} />}
              {file.actions.includes("close") && (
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
        )}
      </div>
    </div>
  );
}
