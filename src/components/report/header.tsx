import clsx from "clsx";
import type { ReactNode } from "react";
import { formatDate } from "@/domain/dates";
import type { Report } from "@/domain/report";
import { ago, timeTaken } from "@/domain/pace";
import type { FullView } from "@/domain/views";
import { Badge } from "../ui/badge";

/** Used when a person prepared it, so no agent wrote a headline. */
const HEADLINES = {
  likely_decline: "This is outside what we cover.",
  needs_referral: "This is above an underwriter's usual limit. Quote or decline it, or refer it if you're unsure.",
  needs_judgment: "We cover this kind of business, but part of it needs your judgment.",
  strong_fit: "Every check passed.",
} as const;

/** When it came in, and how long it has waited or took. */
function received({ receivedAt, receivedOn, daysOpen, status, decisions, emails }: FullView): string {
  const decision = decisions.findLast(({ current }) => current);
  const told = decision && emails.findLast(({ decisionId, status: sending }) => decisionId === decision.id && sending === "sent");
  const since = told ? `replied in ${timeTaken(receivedAt, told.at).toLowerCase()}` : status === "closed" ? null : ago(daysOpen).toLowerCase();
  return ["Received " + formatDate(receivedOn), since].filter(Boolean).join(", ");
}

/** `decide` sits above the reader's own part, where the eye goes after the name. */
export function ReportHeader({ file, report, working, decide }: { file: FullView; report: Report; working: boolean; decide?: ReactNode }) {
  const change = file.changes.findLast(({ status }) => status === "done");
  const onHold = file.gaps.length > 0 && (file.status === "needs_information" || file.status === "waiting_for_broker");
  const incomplete = file.gaps.length + file.missing.length > 0;
  // While something essential is missing, "Every check passed" would mislead.
  const headline = file.recommendation?.finding ?? (file.group && !onHold ? HEADLINES[file.group] : null);
  return (
    <header className={clsx("grid items-start gap-x-6 gap-y-4", decide && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold wrap-anywhere">{file.insuredName}</h1>
        <p className="text-sm text-ink-muted">{[report.place, file.brokerFirm, file.reference, received(file)].filter(Boolean).join(" · ")}</p>
        {!working && (
          <>
            {headline && <p className="max-w-prose">{headline}</p>}
            <div className="flex flex-wrap gap-2 empty:hidden">
              {incomplete && <Badge tone="warn">{onHold ? "On hold" : "Incomplete report"}</Badge>}
              {file.byHand && <Badge tone="warn">Prepared by hand</Badge>}
              {change && <Badge tone="neutral">{`Updated after ${change.by.split(" ")[0]}'s feedback`}</Badge>}
            </div>
          </>
        )}
      </div>
      {decide}
    </header>
  );
}
