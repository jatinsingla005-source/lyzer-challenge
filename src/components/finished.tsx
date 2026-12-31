import Link from "next/link";
import { isFinished, outcomeOf } from "@/domain/decision-queue";
import { formatDate } from "@/domain/dates";
import { timeTaken } from "@/domain/pace";
import type { FileRow, Queue } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import { nameOf, RECOMMENDED } from "./case-list";
import { countOf } from "./file-table";
import { ListPage } from "./queue";
import { Badge } from "./ui/badge";
import { EmptyState } from "./ui/states";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";

const OUTCOMES = {
  quoted: { label: "Quoted", tone: "good" },
  declined: { label: "Declined", tone: "bad" },
  closed: { label: "Closed", tone: "neutral" },
  hidden: { label: "Decided", tone: "neutral" },
} as const;
/** A referred case shows the assistant its status and nothing more. */
const HIDDEN = "Not shown to you";

function Finished({ file }: { file: FileRow }) {
  const { details } = file;
  const outcome = outcomeOf(file);
  const { label, tone } = OUTCOMES[outcome];
  const hidden = outcome === "hidden";
  return (
    <TableRow>
      <TableCell className="min-w-44 font-medium wrap-anywhere">
        <Link href={`/submissions/${file.id}`} className="inline-flex min-h-6 items-center text-brand underline-offset-4 hover:underline">
          {nameOf(file)}
        </Link>
        <span className="block font-normal text-ink-muted">{[file.reference, details?.brokerFirm].filter(Boolean).join(" · ")}</span>
      </TableCell>
      <TableCell>{hidden ? HIDDEN : details?.recommends ? RECOMMENDED[details.recommends].label : "No recommendation"}</TableCell>
      <TableCell className="min-w-44">
        <Badge tone={tone}>{label}</Badge>
        {outcome === "closed" && details?.closedReason && <span className="mt-1 block wrap-anywhere text-ink-muted">{details.closedReason}</span>}
      </TableCell>
      <TableCell>
        {hidden ? (
          HIDDEN
        ) : outcome !== "closed" && details ? (
          <>
            {details.decidedBy}
            {details.decidedAt && <span className="block text-ink-muted">{formatMoment(details.decidedAt)}</span>}
          </>
        ) : (
          "No decision"
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap">{formatDate(file.receivedOn)}</TableCell>
      <TableCell className="whitespace-nowrap">{hidden ? HIDDEN : outcome !== "closed" && details?.repliedAt ? timeTaken(file.receivedAt, details.repliedAt) : "No reply"}</TableCell>
    </TableRow>
  );
}

/** Every finished case: what the agent advised, what a person decided, and how long the broker waited. */
export function FinishedReports({ queue }: { queue: Queue }) {
  const files = queue.files.filter(isFinished).sort((a, b) => (b.details?.decidedAt ?? b.receivedAt).localeCompare(a.details?.decidedAt ?? a.receivedAt));
  return (
    <ListPage title="Reports">
      {files.length ? (
        <Table caption={countOf(files.length, "finished report")}>
          <thead>
            <tr>
              {["Business", "Agent recommended", "Decision", "Decided by", "Received", "Time to reply"].map((title) => (
                <TableHeader key={title}>{title}</TableHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <Finished key={file.id} file={file} />
            ))}
          </tbody>
        </Table>
      ) : (
        <EmptyState title="No finished reports yet">Once the broker knows the decision, the report is kept here with who decided and how long it took.</EmptyState>
      )}
    </ListPage>
  );
}
