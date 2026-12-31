import { actionsFor } from "@/domain/action-list";
import { HOME } from "@/domain/navigation";
import type { Status } from "@/domain/statuses";
import type { Queue } from "@/domain/views";
import { CaseRow, ListRow, ListSection, Rows } from "../case-list";
import { NewSubmission, OTHER_EMAILS } from "../cases";
import { RefreshWhilePreparing } from "../file/live";
import { ListPage } from "../queue";
import { EmptyState } from "../ui/states";
import { Figures, replySpeed } from "./figures";

const FIGURES: { label: string; status: Status }[] = [
  { label: "Missing details", status: "needs_information" },
  { label: "Waiting for brokers", status: "waiting_for_broker" },
  { label: "Ready to send", status: "ready_to_send" },
];

/** The assistant's day: what's open, and what to do next. */
export function AssistantHome({ queue: { files }, otherEmails }: { queue: Queue; otherEmails: number }) {
  const count = (...statuses: Status[]) => files.filter(({ status }) => statuses.includes(status)).length;
  const preparing = count("received", "preparing");
  const actions = actionsFor(files, otherEmails);
  return (
    <ListPage title={HOME.assistant} action={<NewSubmission />}>
      <Figures
        figures={[
          ...FIGURES.map(({ label, status }) => {
            const number = count(status);
            return { label, value: String(number), ...(number ? { href: `/cases?show=${status}` } : {}) };
          }),
          replySpeed(files),
        ]}
      />
      {preparing > 0 && (
        <>
          <RefreshWhilePreparing />
          <p role="status" className="text-sm">
            {preparing === 1 ? "1 report is" : `${preparing} reports are`} being prepared. This page updates by itself.
          </p>
        </>
      )}
      <ListSection title="To do" id="to-do">
        {actions.length ? (
          <Rows>
            {actions.map(({ kind, file, text }) =>
              file ? <CaseRow key={file.id} file={file} text={text} /> : <ListRow key={kind} href={`/cases?show=${OTHER_EMAILS}`} title={text} />,
            )}
          </Rows>
        ) : (
          <EmptyState title="Nothing to do" heading="h3">
            Reports appear here when they need you.
          </EmptyState>
        )}
      </ListSection>
    </ListPage>
  );
}
