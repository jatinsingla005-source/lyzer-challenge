import Link from "next/link";
import type { ReactNode } from "react";
import { HOME } from "@/domain/navigation";
import { formatDate } from "@/domain/dates";
import { decisionQueue, type DecisionQueue as Waiting, summaryOf } from "@/domain/decision-queue";
import type { Group } from "@/domain/grouping";
import { isNewsForAssistant } from "@/domain/handover";
import { fullDollars } from "@/domain/labels";
import type { Role } from "@/domain/people";
import type { Status } from "@/domain/statuses";
import type { Queue } from "@/domain/views";
import type { listOtherEmails } from "@/server/files/sorting";
import { RefreshWhilePreparing } from "./file/live";
import { Figure } from "./figure";
import { countOf, FileTable } from "./file-table";
import { OtherEmails } from "./other-emails";
import { GroupBadge } from "./status-badge";
import { EmptyState } from "./ui/states";
import { Tabs } from "./ui/tabs";

const soonest = (count: number) => (count === 1 ? countOf(count) : `${countOf(count)}, soonest deadline first`);

export const ListPage = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <div className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {action}
    </div>
    {children}
  </div>
);

const TABS: { value: string; label: string; statuses: readonly Status[]; empty: string }[] = [
  { value: "needs", label: "Needs information", statuses: ["needs_information", "failed"], empty: "Files with something missing, or that couldn't be prepared, appear here." },
  { value: "ready", label: "Ready to send", statuses: ["ready_to_send"], empty: "Complete files appear here, ready for an underwriter." },
  { value: "waiting", label: "Waiting for broker", statuses: ["waiting_for_broker"], empty: "Files appear here after you ask the broker a question." },
  { value: "preparing", label: "Preparing", statuses: ["received", "preparing"], empty: "New submissions appear here while the documents are read." },
  { value: "sent", label: "Sent on", statuses: ["with_underwriter", "with_senior", "compliance_hold", "decided", "closed"], empty: "Files that others are working on, and finished ones, appear here." },
];

/** The assistant's day, grouped by what to do next. */
export function AssistantQueue({ queue: { files }, emails }: { queue: Queue; emails: Awaited<ReturnType<typeof listOtherEmails>> }) {
  const groups = TABS.map((tab) => ({ ...tab, files: files.filter(({ status }) => tab.statuses.includes(status)) }));
  const active = files.filter(({ status }) => status !== "closed" && status !== "decided").map(({ id, reference, insuredName }) => ({ id, name: `${insuredName} (${reference})` }));
  return (
    <ListPage
      title={HOME.assistant}
      action={
        <Link
          href="/submissions/new"
          className="inline-flex min-h-10 items-center rounded border border-control-line bg-surface px-4 py-2 text-sm font-medium hover:bg-canvas"
        >
          Upload a submission
        </Link>
      }
    >
      {groups[3]!.files.length > 0 && <RefreshWhilePreparing />}
      <Tabs
        label="Submissions by next step"
        defaultValue={groups.find((group) => group.files.length)?.value ?? "needs"}
        tabs={[
          ...groups.map(({ value, label, files: rows, statuses, empty }) => ({
            value,
            label,
            count: rows.length,
            content: rows.length ? (
              <FileTable
                files={rows}
                caption={soonest(rows.length)}
                waiting={value === "waiting"}
                markNew={({ status }) => isNewsForAssistant(status)}
                hide={value === "sent" ? [] : statuses.length > 1 ? ["assigned"] : ["status", "assigned"]}
              />
            ) : (
              <EmptyState title="Nothing here">{empty}</EmptyState>
            ),
          })),
          {
            value: "other",
            label: "Other emails",
            count: emails.length,
            content: emails.length ? (
              <OtherEmails emails={emails} files={active} />
            ) : (
              <EmptyState title="Nothing here">Emails that don&apos;t belong to a submission appear here, for you to sort.</EmptyState>
            ),
          },
        ]}
      />
    </ListPage>
  );
}

const WHY: Record<Group, string> = {
  likely_decline: "Outside what we cover",
  needs_referral: "Above an underwriter's authority",
  needs_judgment: "Something needs a closer look",
  strong_fit: "Nothing found against it",
};

function Overview({ queue }: { queue: Waiting }) {
  const { waiting, urgent, value, unknownValues, nextDue } = summaryOf(queue);
  const replies = queue.toReply.length;
  return (
    <dl className="grid gap-x-8 gap-y-6 pb-2 sm:grid-cols-2 lg:grid-cols-4">
      <Figure label="Waiting for your decision" value={String(waiting)} note={urgent ? `${urgent} urgent` : "None urgent"} />
      <Figure
        label="Total insured value"
        value={fullDollars(value)}
        note={unknownValues ? `Without ${unknownValues} whose value isn't known yet` : "Of the files waiting for you"}
      />
      <Figure label="Next reply due" value={nextDue ? formatDate(nextDue) : "None"} note="The soonest date a broker expects an answer" />
      <Figure label="Brokers still to tell" value={String(replies)} note={replies ? "You've decided, but the email hasn't gone" : "Every decision has been sent"} />
    </dl>
  );
}

/** What an underwriter decides next, in the order to do it. */
export function DecisionQueue({ role, queue, hint, fill }: { role: Role; queue: Queue; hint?: string | undefined; fill?: ReactNode }) {
  const mine = decisionQueue(role, queue.files);
  const { toDecide, toReply, elsewhere, finished, wroteAgain } = mine;
  const waiting = toDecide.reduce((total, { files }) => total + files.length, 0);
  return (
    <ListPage title={HOME[role]}>
      {queue.files.length > 0 && <Overview queue={mine} />}
      {wroteAgain.length > 0 && (
        <ul className="grid gap-1">
          {wroteAgain.map(({ id, insuredName, reference }) => (
            <li key={id}>
              <Link href={`/submissions/${id}`} className="inline-flex min-h-6 items-center font-medium text-brand underline underline-offset-4">
                The broker wrote about {insuredName ?? reference} after your decision
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Tabs
        label="Files by next step"
        defaultValue={waiting === 0 && toReply.length > 0 ? "reply" : "decide"}
        tabs={[
          {
            value: "decide",
            label: "To decide",
            count: waiting,
            content: waiting ? (
              <FileTable
                caption={waiting === 1 ? countOf(1) : `${countOf(waiting)}. In each group, the soonest deadline is first, then the largest value.`}
                hide={["status", "assigned"]}
                advice
                markNew={() => true}
                groups={toDecide.map(({ group, files }) => ({
                  key: group ?? "none",
                  heading: (
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {group && <GroupBadge group={group} />}
                      <span className="text-ink-muted">{group ? WHY[group] : "Not grouped yet"}</span>
                    </span>
                  ),
                  files,
                }))}
              />
            ) : (
              <EmptyState title="Nothing to decide" action={fill}>
                {role === "senior_underwriter"
                  ? "Files appear here when an underwriter refers them to you."
                  : "Files appear here once the assistant sends them to you."}
                {hint && ` ${hint}`}
              </EmptyState>
            ),
          },
          {
            value: "reply",
            label: "Reply not sent",
            count: toReply.length,
            content: toReply.length ? (
              <FileTable files={toReply} caption={soonest(toReply.length)} hide={["status", "assigned"]} />
            ) : (
              <EmptyState title="Every broker has been told">Files you&apos;ve decided stay here until the email to the broker is sent.</EmptyState>
            ),
          },
          {
            value: "elsewhere",
            label: "With others",
            count: elsewhere.length,
            content: elsewhere.length ? (
              <FileTable files={elsewhere} caption={soonest(elsewhere.length)} />
            ) : (
              <EmptyState title="Nothing here">Files you&apos;ve referred, or sent back with a question, appear here.</EmptyState>
            ),
          },
          {
            value: "finished",
            label: "Finished",
            count: finished.length,
            content: finished.length ? (
              <FileTable files={finished} caption={soonest(finished.length)} />
            ) : (
              <EmptyState title="Nothing here yet">Files appear here once the broker has been told, or the file is closed.</EmptyState>
            ),
          },
        ]}
      />
    </ListPage>
  );
}

/** Where every submission is. Operations sees no business names. */
export function StatusQueue({ queue: { files } }: { queue: Queue }) {
  return (
    <ListPage title="Submissions">
      {files.length ? (
        <FileTable files={files} caption={soonest(files.length)} />
      ) : (
        <EmptyState title="Nothing here yet">The status of each submission appears here as it arrives.</EmptyState>
      )}
    </ListPage>
  );
}

/** Possible sanctions matches. Nobody else can act on these files until compliance answers. */
export function HoldsQueue({ queue, hint }: { queue: Queue; hint?: string | undefined }) {
  const files = queue.files.filter(({ status }) => status === "compliance_hold");
  return (
    <ListPage title="Holds">
      {files.length ? (
        <>
          <p className="max-w-prose">These may match a name on the sanctions list. Open each one to clear the match or confirm it. Nobody can decide or email about them until then.</p>
          <FileTable files={files} caption={soonest(files.length)} waiting hide={["status", "assigned"]} />
        </>
      ) : (
        <EmptyState title="Nothing on hold">
          A submission appears here when a name in it may match the sanctions list. You then clear the match or confirm it.
          {hint && ` ${hint}`}
        </EmptyState>
      )}
    </ListPage>
  );
}

/** Every submission, newest first, with a way into its full record. */
export function RecordsList({ queue: { files, notShown }, waiting = [] }: { queue: Queue; waiting?: readonly { href: string; text: string }[] }) {
  const newest = files.toSorted((a, b) => b.receivedAt.localeCompare(a.receivedAt) || b.reference.localeCompare(a.reference));
  return (
    <ListPage title="Records">
      {waiting.length > 0 && (
        <ul className="grid gap-1">
          {waiting.map(({ href, text }) => (
            <li key={href}>
              <Link href={href} className="inline-flex min-h-6 items-center font-medium text-brand underline underline-offset-4">
                {text}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="max-w-prose">Open a submission to see everything that happened to it, who did it and when. To find one, use the search above.</p>
      {notShown > 0 && (
        <p>
          {notShown === 1 ? "1 more file hasn't" : `${notShown} more files haven't`} been sent to an underwriter, so you can&apos;t open{" "}
          {notShown === 1 ? "it" : "them"} yet.
        </p>
      )}
      {newest.length ? (
        <FileTable
          files={newest}
          caption={newest.length === 1 ? countOf(1) : `${countOf(newest.length)}, newest first`}
          linkTo={({ id, details }) => (details ? `/records/${id}` : `/submissions/${id}`)}
        />
      ) : (
        <EmptyState title="Nothing here yet">
          {notShown > 0 ? "Submissions appear here once the assistant sends them to an underwriter." : "Every submission appears here as it arrives."}
        </EmptyState>
      )}
    </ListPage>
  );
}
