import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { type ActionItem, actionsFor } from "@/domain/action-list";
import { formatDate } from "@/domain/dates";
import { HOME } from "@/domain/navigation";
import type { Status } from "@/domain/statuses";
import type { Queue } from "@/domain/views";
import { RefreshWhilePreparing } from "../file/live";
import { ListPage } from "../queue";
import { NewSubmission, OTHER_EMAILS } from "../reports";
import { EmptyState } from "../ui/states";
import { Figures } from "./figures";

const FIGURES: { label: string; status: Status }[] = [
  { label: "Missing details", status: "needs_information" },
  { label: "Waiting for brokers", status: "waiting_for_broker" },
  { label: "Ready to send", status: "ready_to_send" },
];

function Item({ item: { file, text } }: { item: ActionItem }) {
  return (
    <li className="relative flex items-center gap-4 px-5 py-4 hover:bg-canvas">
      <span className="grid min-w-0 flex-1 gap-1">
        {/* The link covers the whole row, so there is one large thing to click. */}
        <Link href={file ? `/submissions/${file.id}` : `/reports?show=${OTHER_EMAILS}`} className="font-medium text-brand wrap-anywhere after:absolute after:inset-0">
          {file ? (file.insuredName ?? file.reference) : text}
        </Link>
        {file && <span className="text-sm">{text}</span>}
      </span>
      {file && (
        <span className="text-right text-sm text-ink-muted">
          Due {formatDate(file.deadline)}
          {file.urgent && <span className="block font-medium text-warn">Urgent</span>}
        </span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-control-line" />
    </li>
  );
}

/** The assistant's day: what's open, and what to do next. */
export function AssistantHome({ queue: { files }, otherEmails }: { queue: Queue; otherEmails: number }) {
  const count = (...statuses: Status[]) => files.filter(({ status }) => statuses.includes(status)).length;
  const preparing = count("received", "preparing");
  const actions = actionsFor(files, otherEmails);
  return (
    <ListPage title={HOME.assistant} action={<NewSubmission />}>
      <Figures
        figures={FIGURES.map(({ label, status }) => {
          const number = count(status);
          return { label, value: String(number), ...(number ? { href: `/reports?show=${status}` } : {}) };
        })}
      />
      {preparing > 0 && (
        <>
          <RefreshWhilePreparing />
          <p role="status" className="text-sm">
            {preparing === 1 ? "1 report is" : `${preparing} reports are`} being prepared. This page updates by itself.
          </p>
        </>
      )}
      <section aria-labelledby="to-do" className="grid gap-3">
        <h2 id="to-do" className="text-xl font-semibold">
          To do
        </h2>
        {actions.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {actions.map((item) => (
              <Item key={item.file?.id ?? item.kind} item={item} />
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing to do" heading="h3">
            Reports appear here when they need you.
          </EmptyState>
        )}
      </section>
    </ListPage>
  );
}
