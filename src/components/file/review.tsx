import { formatDate } from "@/domain/dates";
import { openFacts } from "@/domain/facts";
import { categoryOf } from "@/domain/guide";
import { fullDollars, showValue } from "@/domain/labels";
import { draftDecision, draftReferred } from "@/domain/letters";
import type { FullView, RuleView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import type { AuditLine } from "@/server/files/read";
import { GroupBadge, StatusBadge } from "../status-badge";
import { Badge } from "../ui/badge";
import { Advice, AgentActivity, ConcernItem, latestStep, Progress, SecondCheck, SimilarCases } from "./advice";
import { ReasonAction } from "./forms";
import { DecisionForm } from "./decision";
import { LetterForm } from "./letter";
import { RefreshWhilePreparing, Viewing } from "./live";
import { Conversation, Documents, Facts, FileHeader, HowPrepared, More, Noticed, Section, Timeline } from "./parts";
import { Sources } from "./sources";

const FINDINGS = {
  likely_decline: "This is outside what we cover.",
  needs_referral: "This is above an underwriter's authority, so a senior underwriter should decide.",
  needs_judgment: "This is something we cover, but part of it needs your judgment.",
  strong_fit: "Every check passed.",
} as const;

const sourcesOf = (file: FullView, { factsUsed }: RuleView) => [
  ...new Set(file.facts.filter(({ key }) => factsUsed.includes(key)).flatMap(({ values, accepted }) => (accepted ?? values[0])?.sources ?? [])),
];

const ORDER = ["appetite", "referral", "judgment", "clearance", "contradiction", "completeness"];

const SEVERITIES = ["high", "medium", "low"];

function Attention({ file }: { file: FullView }) {
  const failed = file.rules
    // A sanctions match has its own place beside this list while the file is on hold.
    .filter(({ ruleId, outcome }) => outcome !== "pass" && !(ruleId === "K03" && file.heldFor.length > 0))
    .toSorted((a, b) => ORDER.indexOf(categoryOf(a.ruleId)) - ORDER.indexOf(categoryOf(b.ruleId)));
  const concerns = (file.recommendation?.concerns ?? []).toSorted((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
  const main = concerns.filter(({ severity }) => severity !== "low");
  const minor = concerns.filter(({ severity }) => severity === "low");
  if (!failed.length && !concerns.length) return null;
  return (
    <Section title={`Needs your attention (${failed.length + main.length})`} id="attention">
      {failed.length + main.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {failed.map((rule) => (
            <li key={rule.ruleId} className="grid gap-1 py-3">
              <span className="flex flex-wrap items-center gap-3 font-medium">
                {rule.title}
                {rule.outcome === "missing" && <Badge tone="warn">Not known</Badge>}
              </span>
              <span className="text-sm">{rule.explanation}</span>
              <span className="flex flex-wrap gap-x-4">
                <Sources file={file} sources={sourcesOf(file, rule)} />
              </span>
            </li>
          ))}
          {main.map((concern) => (
            <ConcernItem key={concern.id} file={file} concern={concern} />
          ))}
        </ul>
      )}
      {minor.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer">Minor points ({minor.length})</summary>
          <ul className="divide-y divide-line">
            {minor.map((concern) => (
              <ConcernItem key={concern.id} file={file} concern={concern} />
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function KeyFacts({ file }: { file: FullView }) {
  const book = openFacts(file.facts);
  const show = (key: string) => {
    const value = book.value(key);
    return value === undefined ? "Not known" : showValue(key, value);
  };
  /** "Yes at all 3", or one value for each location when they differ. */
  const everywhere = (field: string) => {
    const each = book.locations.map((number) => show(`locations.${number}.${field}`));
    return each.length > 1 && new Set(each).size === 1 ? `${each[0]} at all ${each.length}` : each.join(", ");
  };
  const rows: [string, string][] = [
    ["Total insured value", file.totalValue === null ? "Not known" : fullDollars(file.totalValue)],
    ["What the business does", show("insured.operations")],
    ["Annual sales", show("insured.annualSales")],
    ["Cover starts", file.coverStart ? formatDate(file.coverStart) : "Not known"],
    ["Locations", String(book.locations.length)],
    ["Year built", everywhere("yearBuilt")],
    ["Sprinklers", everywhere("sprinklers")],
    ["Claims in the history", show("history.claims.count")],
  ];
  return (
    <Section title="Key facts" id="key-facts">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-ink-muted">{label}</dt>
            <dd className="font-medium wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Finding({ file }: { file: FullView }) {
  const { recommendation, group } = file;
  return (
    <Section title="Finding" id="finding">
      <p>{recommendation?.finding ?? (group ? FINDINGS[group] : "The checks haven't finished.")}</p>
      <HowPrepared file={file} />
      {recommendation?.checker.status === "not_checked" && (
        <p>
          <Badge tone="warn">Not double-checked</Badge>
        </p>
      )}
    </Section>
  );
}

function Decided({ file, signedBy }: { file: FullView; signedBy: string }) {
  const decision = file.decisions.findLast(({ current }) => current);
  if (!decision) return null;
  const letter = file.emails.findLast(({ decisionId, status }) => decisionId === decision.id && status !== "sent");
  const written = draftDecision(decision.kind, decision.conditions, { contact: file.brokerContact, insured: file.insuredName, signedBy });
  return (
    <div className="grid gap-8">
      <Section title={decision.kind === "quote" ? "Decision: Quote" : "Decision: Decline"} id="decided">
        <p className="whitespace-pre-line wrap-anywhere">{decision.reason}</p>
        {decision.conditions && <p>Conditions: {decision.conditions}</p>}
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
          <p className="text-sm text-ink-muted">Your reason isn&apos;t in this email. Add anything the broker should know.</p>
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
      <p>Nobody can decide or email about this file until you clear or confirm the match.</p>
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

function YourPart({ file, signedBy }: { file: FullView; signedBy: string }) {
  const { actions, recommendation } = file;
  if (file.status === "decided") return <Decided file={file} signedBy={signedBy} />;
  if (actions.includes("clear_match")) return <Hold file={file} />;
  if (!actions.includes("decline")) return null;
  const unread = (recommendation?.concerns ?? []).filter(({ id, severity }) => severity === "high" && !recommendation!.acknowledged.includes(id));
  return (
    <div className="grid gap-6">
      <DecisionForm
        file={file}
        actions={actions}
        whyNoQuote={file.whyNoQuote}
        unread={unread.map(({ id }) => id)}
        referral={draftReferred({ contact: file.brokerContact, insured: file.insuredName, signedBy })}
      />
      {actions.includes("ask_for_more") && (
        <div>
          <ReasonAction
            file={file}
            action="ask_for_more"
            field="questions"
            label="Ask for more information"
            title="Ask for more information"
            description="The file goes back to the assistant, who writes to the broker."
            reasonLabel="What do you need to know?"
            submit="Send back"
            variant="quiet"
          />
        </div>
      )}
    </div>
  );
}

/** The conclusion on the left, the decision on the right, and everything else one click away. */
export function ReviewFile({ file, record, signedBy, back }: { file: FullView; record: readonly AuditLine[] | null; signedBy: string; back: string }) {
  const working = file.status === "received" || file.status === "preparing";
  const badges = (
    <>
      {file.group && <GroupBadge group={file.group} />}
      <StatusBadge status={file.status} />
    </>
  );
  return (
    <div className="grid gap-8">
      <Viewing fileId={file.id} />
      {working && <RefreshWhilePreparing />}
      <FileHeader file={file} back={back} line={file.brokerFirm} badge={badges} />
      <Progress file={file} />
      {file.status === "closed" && <p>This file is closed. {file.closedReason}</p>}
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-8">
          {working ? <p>The AI agents are working on this. This page updates by itself.{latestStep(file) && ` Latest step: ${latestStep(file)}.`}</p> : <Finding file={file} />}
          <Attention file={file} />
          <SecondCheck file={file} />
          {!working && <SimilarCases file={file} />}
          {!working && <KeyFacts file={file} />}
          <Noticed file={file} />
        </div>
        <div className="grid content-start gap-8 lg:border-l lg:border-line lg:pl-8">
          <Advice file={file} />
          <YourPart file={file} signedBy={signedBy} />
        </div>
      </div>
      <div className="border-b border-line">
        <More title="All facts">
          <Facts file={file} />
        </More>
        <More title="Documents">
          <Documents file={file} />
        </More>
        <More title="Emails and notes">
          <Conversation file={file} />
        </More>
        <More title="Activity">
          <AgentActivity file={file} />
        </More>
        {record && (
          <More title="The record">
            <Timeline lines={record} />
          </More>
        )}
      </div>
    </div>
  );
}
