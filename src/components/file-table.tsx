import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate } from "@/domain/dates";
import { fullDollars } from "@/domain/labels";
import type { FileRow } from "@/domain/views";
import { StatusBadge } from "./status-badge";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";

const assignedTo = ({ people }: FileRow) =>
  [people.assistant, people.underwriter, people.senior].filter((name) => name !== null).join(", ") || "Nobody yet";

const days = (count: number) => (count === 0 ? "Since today" : count === 1 ? "1 working day" : `${count} working days`);

export const countOf = (count: number) => (count === 1 ? "1 submission" : `${count} submissions`);

/** One list of files. `groups` puts a heading above each part of it. */
export function FileTable({
  files,
  groups = [{ key: "all", files: files ?? [] }],
  caption,
  hide = [],
  waiting = false,
  linkTo = ({ id }) => `/submissions/${id}`,
}: {
  files?: readonly FileRow[];
  groups?: readonly { key: string; heading?: ReactNode; files: readonly FileRow[] }[];
  caption: string;
  hide?: readonly ("status" | "assigned")[];
  waiting?: boolean;
  linkTo?: (file: FileRow) => string;
}) {
  const rows = groups.flatMap((group) => group.files);
  // The server leaves these out for roles that may not see them, so there is nothing to show.
  const named = rows.some(({ insuredName }) => insuredName);
  const detailed = rows.some(({ details }) => details);
  const showStatus = !hide.includes("status");
  const showAssigned = !hide.includes("assigned");
  const columns = 2 + (named ? 1 : 0) + (detailed ? 2 : 0) + (showStatus ? 1 : 0) + (waiting ? 1 : 0) + (showAssigned ? 1 : 0);
  const link = (file: FileRow, text: string) => (
    <Link href={linkTo(file)} className="inline-flex min-h-6 items-center text-brand underline underline-offset-4">
      {text}
    </Link>
  );
  return (
    <Table caption={caption}>
      <thead>
        <tr>
          {named && <TableHeader>Business</TableHeader>}
          <TableHeader>Reference</TableHeader>
          {detailed && <TableHeader>Broker</TableHeader>}
          {detailed && <TableHeader className="text-right">Total insured value</TableHeader>}
          {showStatus && <TableHeader>Status</TableHeader>}
          <TableHeader>Reply due</TableHeader>
          {waiting && <TableHeader>Waiting</TableHeader>}
          {showAssigned && <TableHeader>Assigned to</TableHeader>}
        </tr>
      </thead>
      {groups.map(({ key, heading, files: each }) => (
        <tbody key={key}>
          {heading && (
            <tr className="border-b border-line bg-canvas">
              <th scope="rowgroup" colSpan={columns} className="px-4 py-2 font-normal">
                {heading}
              </th>
            </tr>
          )}
          {each.map((file) => (
            <TableRow key={file.id}>
              {named && <TableCell className="min-w-44 font-medium wrap-anywhere">{link(file, file.insuredName ?? file.reference)}</TableCell>}
              <TableCell className="whitespace-nowrap">{named ? file.reference : link(file, file.reference)}</TableCell>
              {detailed && <TableCell>{file.details?.brokerFirm}</TableCell>}
              {detailed && (
                <TableCell className="text-right">
                  {file.details && (file.details.totalValue === null ? "Not known yet" : fullDollars(file.details.totalValue))}
                </TableCell>
              )}
              {showStatus && (
                <TableCell>
                  <StatusBadge status={file.status} />
                  {file.details?.replyNotSent && <span className="mt-1 block font-medium text-warn">Reply not sent</span>}
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap">
                {formatDate(file.deadline)}
                {file.urgent && <span className="block font-medium text-warn">Urgent</span>}
              </TableCell>
              {waiting && <TableCell className="whitespace-nowrap">{days(file.waitingDays)}</TableCell>}
              {showAssigned && <TableCell>{assignedTo(file)}</TableCell>}
            </TableRow>
          ))}
        </tbody>
      ))}
    </Table>
  );
}
