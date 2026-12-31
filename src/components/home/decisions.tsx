import Link from "next/link";
import type { ReactNode } from "react";
import { byLongestOpen } from "@/domain/approvals";
import { decisionQueue, summaryOf } from "@/domain/decision-queue";
import { HOME } from "@/domain/navigation";
import { ago } from "@/domain/pace";
import type { Queue } from "@/domain/views";
import { Unfinished } from "../approvals";
import { CaseRow, ListSection, Rows, valueOf } from "../case-list";
import { ListPage } from "../queue";
import { EmptyState } from "../ui/states";
import { Figures, replySpeed } from "./figures";

/** Enough to start with. Approvals has the rest. */
const FIRST = 5;

/** The underwriter's day: how much waits, how fast we are, and where to start. `empty` says how an empty desk gets filled. */
export function Decisions({ queue, empty }: { queue: Queue; empty?: ReactNode }) {
  const mine = decisionQueue("underwriter", queue.files);
  const { waiting, longest } = summaryOf(mine);
  const oldest = mine.toDecide.flatMap(({ files }) => files).sort(byLongestOpen);
  const left = waiting - FIRST;
  return (
    <ListPage title={HOME.underwriter}>
      <Unfinished {...mine} />
      {(waiting > 0 || queue.files.some(({ details }) => details?.repliedAt)) && (
        <Figures
          figures={[
            { label: "To decide", value: String(waiting), ...(waiting ? { href: "/approvals" } : {}) },
            { label: "Oldest received", value: longest === null ? "None" : ago(longest) },
            replySpeed(queue.files),
          ]}
        />
      )}
      {waiting === 0 ? (
        (empty ?? <EmptyState title="Nothing to decide">Reports appear here once the assistant sends them to you.</EmptyState>)
      ) : (
        <ListSection
          title="Start here"
          id="start"
          action={
            left > 0 && (
              <Link href="/approvals" className="inline-flex min-h-6 items-center text-sm text-brand underline underline-offset-4">
                {left} more to decide
              </Link>
            )
          }
        >
          <p className="text-sm text-ink-muted">Longest open first, with what the agent recommends.</p>
          <Rows>
            {oldest.slice(0, FIRST).map((file) => (
              <CaseRow key={file.id} file={file} text={[valueOf(file), ...(file.details?.standsOut ?? [])].join(" · ")} recommend markNew />
            ))}
          </Rows>
        </ListSection>
      )}
    </ListPage>
  );
}
