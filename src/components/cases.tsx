import clsx from "clsx";
import Link from "next/link";
import { isFinished } from "@/domain/decision-queue";
import { isNewsForAssistant } from "@/domain/handover";
import type { Role } from "@/domain/people";
import { type Status, STATUS_NAMES, STATUSES } from "@/domain/statuses";
import type { Queue } from "@/domain/views";
import type { listOtherEmails } from "@/server/files/sorting";
import { RefreshWhilePreparing } from "./file/live";
import { countOf, FileTable } from "./file-table";
import { OtherEmails } from "./other-emails";
import { ListPage } from "./queue";
import { EmptyState } from "./ui/states";

export const OTHER_EMAILS = "emails";

export const NewSubmission = () => (
  <Link href="/submissions/new" className="inline-flex min-h-10 items-center rounded border border-line bg-surface px-4 py-2 text-sm font-medium hover:border-control-line">
    New submission
  </Link>
);

function Filter({ show, label, count, current }: { show?: string; label: string; count: number; current: boolean }) {
  return (
    <Link
      href={show ? `/cases?show=${show}` : "/cases"}
      aria-current={current ? "true" : undefined}
      className={clsx(
        "inline-flex min-h-8 items-center gap-2 rounded-full border px-3 text-sm font-medium",
        current ? "border-brand/20 bg-brand-soft text-brand" : "border-line bg-surface hover:border-control-line",
      )}
    >
      {label} <span className="font-normal">{count}</span>
    </Link>
  );
}

/** Every case that still needs something. A filter appears only for a status that has some, or that they're looking at. */
export function Cases({ role, queue, emails, show }: { role: Role; queue: Queue; emails: Awaited<ReturnType<typeof listOtherEmails>>; show: string | undefined }) {
  const files = queue.files.filter((file) => !isFinished(file));
  const status = STATUSES.find((each) => each === show);
  const sorting = role === "assistant" && show === OTHER_EMAILS;
  const having = (each: Status) => files.filter((file) => file.status === each);
  const shown = status ? having(status) : files;
  const active = files.filter((file) => file.status !== "closed" && file.status !== "decided").map(({ id, reference, insuredName }) => ({ id, name: `${insuredName} (${reference})` }));
  return (
    <ListPage title="Cases" action={role === "assistant" && <NewSubmission />}>
      {files.some((file) => file.status === "received" || file.status === "preparing") && <RefreshWhilePreparing />}
      {files.length + emails.length > 0 && (
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          <Filter label="All" count={files.length} current={!status && !sorting} />
          {STATUSES.filter((each) => each === status || having(each).length > 0).map((each) => (
            <Filter key={each} show={each} label={STATUS_NAMES[each]} count={having(each).length} current={each === status} />
          ))}
          {(emails.length > 0 || sorting) && <Filter show={OTHER_EMAILS} label="Other emails" count={emails.length} current={sorting} />}
        </nav>
      )}
      {sorting ? (
        emails.length ? (
          <OtherEmails emails={emails} files={active} />
        ) : (
          <EmptyState title="Nothing here">Emails that don&apos;t belong to a submission appear here, for you to sort.</EmptyState>
        )
      ) : shown.length ? (
        <FileTable
          files={shown}
          caption={countOf(shown.length, "open case")}
          waiting={status === "waiting_for_broker"}
          hide={["assigned"]}
          markNew={(file) => role !== "assistant" || isNewsForAssistant(file.status)}
        />
      ) : (
        <EmptyState title="Nothing here">{role === "assistant" ? "Cases appear here as submissions arrive." : "Cases appear here once the assistant sends them to you."}</EmptyState>
      )}
    </ListPage>
  );
}
