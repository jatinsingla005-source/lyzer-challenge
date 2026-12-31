import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { approvalsFor } from "@/domain/approvals";
import { byRecommendation, decisionQueue, type RecommendationColumn } from "@/domain/decision-queue";
import { ago } from "@/domain/pace";
import type { FileRow, Queue } from "@/domain/views";
import { CaseRow, Fresh, ListSection, nameOf, RECOMMENDED, Rows, valueOf } from "./case-list";
import { ListPage } from "./queue";
import { EmptyState } from "./ui/states";

const HEADINGS = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad" } as const;

/** Decisions the broker hasn't heard about, and brokers who wrote after one. */
export function Unfinished({ toReply, wroteAgain }: { toReply: readonly FileRow[]; wroteAgain: readonly FileRow[] }) {
  const items = [
    ...toReply.map((file) => ({ file, text: `Send the broker your decision on ${nameOf(file)}` })),
    ...wroteAgain.map((file) => ({ file, text: `The broker wrote about ${nameOf(file)} after your decision` })),
  ];
  if (!items.length) return null;
  return (
    <section aria-labelledby="unfinished" className="grid gap-2 rounded-card border border-line bg-surface p-5">
      <h2 id="unfinished" className="font-semibold">
        Still to finish
      </h2>
      <ul className="grid gap-1">
        {items.map(({ file, text }) => (
          <li key={text}>
            <Link href={`/submissions/${file.id}`} className="inline-flex min-h-6 items-center text-brand underline underline-offset-4">
              {text}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Report({ file }: { file: FileRow }) {
  const { id, details, daysOpen } = file;
  return (
    <li className="group relative grid gap-1 px-5 py-4 hover:bg-canvas">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* The link covers the whole row, so there is one large thing to click. */}
        <Link href={`/submissions/${id}`} className="font-medium wrap-anywhere group-hover:text-brand after:absolute after:inset-0">
          {nameOf(file)}
        </Link>
        <Fresh file={file} />
      </span>
      <span className="text-sm text-ink-muted">
        {valueOf(file)} · received {ago(daysOpen).toLowerCase()}
      </span>
      {details && details.standsOut.length > 0 && <span className="text-sm text-ink-muted">{details.standsOut.join(", ")}</span>}
    </li>
  );
}

function Column({ column: { recommendation, files } }: { column: RecommendationColumn }) {
  const advice = recommendation && RECOMMENDED[recommendation];
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      <h3 className={clsx("flex items-center justify-between gap-2 border-b border-line px-5 py-3 font-semibold", advice && HEADINGS[advice.tone])}>
        {advice ? advice.label : "No recommendation"}
        <span className="font-normal">{files.length}</span>
      </h3>
      {files.length ? (
        <ul className="divide-y divide-line">
          {files.map((file) => (
            <Report key={file.id} file={file} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-ink-muted">None</p>
      )}
    </div>
  );
}

const Page = ({ empty, children }: { empty: string | false; children: ReactNode }) => (
  <ListPage title="Approvals">{empty ? <EmptyState title="Nothing waits for you">{empty}</EmptyState> : children}</ListPage>
);

/** What an underwriter decides, by what the agent recommends. */
export function DecisionApprovals({ queue }: { queue: Queue }) {
  const mine = decisionQueue("underwriter", queue.files);
  const columns = byRecommendation(mine);
  const deciding = mine.toDecide.length > 0;
  return (
    <Page empty={!deciding && mine.toReply.length + mine.wroteAgain.length === 0 && "Reports appear here once the assistant sends them to you."}>
      <Unfinished {...mine} />
      {deciding && (
        <ListSection title="Reports to decide" id="to-decide">
          <p className="text-sm text-ink-muted">Sorted by what the agent recommends. You decide.</p>
          <div className={clsx("grid items-start gap-4 md:grid-cols-2", columns.length > 3 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
            {columns.map((column) => (
              <Column key={column.recommendation ?? "none"} column={column} />
            ))}
          </div>
        </ListSection>
      )}
    </Page>
  );
}

/** What the agents have written that only goes out when the assistant sends it. */
export function AssistantApprovals({ queue: { files } }: { queue: Queue }) {
  const { emails, reports } = approvalsFor(files);
  return (
    <Page empty={emails.length + reports.length === 0 && "Emails and reports appear here when they're ready for you to send."}>
      {emails.length > 0 && (
        <ListSection title="Emails to brokers" id="emails">
          <Rows>
            {emails.map((file) => (
              <CaseRow key={file.id} file={file} text={file.details?.firstGap ?? "A question for the broker is written."} />
            ))}
          </Rows>
        </ListSection>
      )}
      {reports.length > 0 && (
        <ListSection title="Reports for the underwriter" id="reports">
          <Rows>
            {reports.map((file) => (
              <CaseRow key={file.id} file={file} text={valueOf(file)} recommend />
            ))}
          </Rows>
        </ListSection>
      )}
    </Page>
  );
}
