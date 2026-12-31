import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate } from "@/domain/dates";
import { byRecommendation, decisionQueue, type RecommendationColumn, summaryOf } from "@/domain/decision-queue";
import { fullDollars } from "@/domain/labels";
import { HOME } from "@/domain/navigation";
import type { FileRow, Queue } from "@/domain/views";
import { ListPage } from "../queue";
import { Badge } from "../ui/badge";
import { EmptyState } from "../ui/states";
import { Figures } from "./figures";

const NAMES = { quote: "Quote", refer: "Refer", decline: "Decline" } as const;

const nameOf = ({ insuredName, reference }: FileRow) => insuredName ?? reference;

/** Decisions the broker hasn't heard about, and brokers who wrote after one. */
function Unfinished({ toReply, wroteAgain }: { toReply: readonly FileRow[]; wroteAgain: readonly FileRow[] }) {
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
  const { id, details, deadline, urgent, isNew } = file;
  const value = details?.totalValue ?? null;
  return (
    <li className="relative grid gap-1 px-5 py-4 hover:bg-canvas">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* The link covers the whole row, so there is one large thing to click. */}
        <Link href={`/submissions/${id}`} className="font-medium text-brand wrap-anywhere after:absolute after:inset-0">
          {nameOf(file)}
        </Link>
        {details?.newMessage ? <Badge tone="info">New message</Badge> : isNew && <Badge tone="info">New</Badge>}
      </span>
      <span className="text-sm">
        {value === null ? "Value not known" : fullDollars(value)} · due {formatDate(deadline)}
        {urgent && <span className="font-medium text-warn"> · Urgent</span>}
      </span>
      {details && details.standsOut.length > 0 && <span className="text-sm text-ink-muted">{details.standsOut.join(", ")}</span>}
    </li>
  );
}

function Column({ column: { recommendation, files } }: { column: RecommendationColumn }) {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      <h3 className="flex items-center justify-between gap-2 border-b border-line px-5 py-3 font-semibold">
        {recommendation ? NAMES[recommendation] : "No recommendation"}
        <span className="font-normal text-ink-muted">{files.length}</span>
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

/** The underwriter's day: what waits for a decision, by what the agent recommends. `empty` says how an empty desk gets filled. */
export function Decisions({ queue, empty }: { queue: Queue; empty?: ReactNode }) {
  const mine = decisionQueue("underwriter", queue.files);
  const { waiting, urgent, value, unknownValues, nextDue } = summaryOf(mine);
  const columns = byRecommendation(mine);
  return (
    <ListPage title={HOME.underwriter}>
      <Unfinished {...mine} />
      {waiting === 0 ? (
        (empty ?? <EmptyState title="Nothing to decide">Reports appear here once the assistant sends them to you.</EmptyState>)
      ) : (
        <>
          <Figures
            figures={[
              { label: "To decide", value: String(waiting), note: urgent ? `${urgent} urgent` : undefined },
              { label: "Insured value", value: fullDollars(value), note: unknownValues ? `Without ${unknownValues} not known yet` : undefined },
              { label: "Next reply due", value: nextDue ? formatDate(nextDue) : "None" },
            ]}
          />
          <section aria-labelledby="recommended" className="grid gap-3">
            <h2 id="recommended" className="text-xl font-semibold">
              Recommended
            </h2>
            <div className={`grid items-start gap-4 md:grid-cols-2 ${columns.length > 3 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
              {columns.map((column) => (
                <Column key={column.recommendation ?? "none"} column={column} />
              ))}
            </div>
          </section>
        </>
      )}
    </ListPage>
  );
}
