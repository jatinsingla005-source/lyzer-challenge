import { formatDate } from "@/domain/dates";
import { ChevronRight } from "lucide-react";
import type { Report } from "@/domain/report";
import { ago, timeTaken } from "@/domain/pace";
import type { CheckedPoint, FullView } from "@/domain/views";
import { Badge } from "../ui/badge";
import { SidePanel } from "../ui/dialog";

/** Used when a person prepared it, so no agent wrote a headline. */
const HEADLINES = {
  likely_decline: "This is outside what we cover.",
  needs_referral: "This is above an underwriter's authority, so a senior underwriter should decide.",
  needs_judgment: "We cover this kind of business, but part of it needs your judgment.",
  strong_fit: "Every check passed.",
} as const;

function Points({ title, points }: { title: string; points: readonly CheckedPoint[] }) {
  if (!points.length) return null;
  return (
    <section className="grid gap-1">
      <h3 className="font-medium">{title}</h3>
      <ul className="divide-y divide-line">
        {points.map(({ text, answer }) => (
          <li key={text} className="grid gap-1 py-3">
            <span className="wrap-anywhere">{text}</span>
            {answer && <span className="text-sm text-ink-muted wrap-anywhere">The first agent answered: {answer}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the second agent made of the first one's work. */
function SecondCheck({ file }: { file: FullView }) {
  const checker = file.recommendation?.checker;
  if (!checker) return null;
  if (checker.status === "not_checked") return <Badge tone="warn">Not double-checked</Badge>;
  const open = checker.points.filter(({ agrees }) => !agrees);
  if (!open.length) return null;
  const title = `The second check disagreed on ${open.length} ${open.length === 1 ? "point" : "points"}`;
  return (
    <SidePanel
      title={title}
      description="A second agent compares every statement with its source."
      trigger={
        <button type="button" className="inline-flex items-center gap-1 rounded hover:underline">
          <Badge tone="warn">{title}</Badge>
          <ChevronRight aria-hidden className="size-4 text-control-line" />
        </button>
      }
    >
      <div className="grid gap-6">
        <Points title="Still open" points={open} />
        <Points title="Dealt with" points={checker.points.filter(({ agrees }) => agrees)} />
      </div>
    </SidePanel>
  );
}

export function ReportHeader({ file, report, working }: { file: FullView; report: Report; working: boolean }) {
  const change = file.changes.findLast(({ status }) => status === "done");
  const onHold = file.gaps.length > 0 && (file.status === "needs_information" || file.status === "waiting_for_broker");
  const decision = file.decisions.findLast(({ current }) => current);
  const told = decision && file.emails.findLast(({ decisionId, status }) => decisionId === decision.id && status === "sent");
  const incomplete = file.gaps.length + file.missing.length > 0;
  // While something essential is missing, "Every check passed" would mislead.
  const headline = file.recommendation?.finding ?? (file.group && !onHold ? HEADLINES[file.group] : null);
  return (
    <header className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold wrap-anywhere">{file.insuredName}</h1>
          <p className="text-sm text-ink-muted">{[report.place, file.brokerFirm, file.reference].filter(Boolean).join(" · ")}</p>
        </div>
        <dl className="text-sm">
          <dt className="text-ink-muted">Received</dt>
          <dd className="font-medium">
            {formatDate(file.receivedOn)}
            <span className="block font-normal text-ink-muted">{told ? `Replied in ${timeTaken(file.receivedAt, told.at).toLowerCase()}` : file.status !== "closed" && ago(file.daysOpen)}</span>
          </dd>
        </dl>
      </div>
      {!working && (
        <>
          {headline && <p className="max-w-prose">{headline}</p>}
          <div className="flex flex-wrap gap-2 empty:hidden">
            {incomplete && <Badge tone="warn">{onHold ? "On hold" : "Incomplete report"}</Badge>}
            {file.byHand && <Badge tone="warn">Prepared by hand</Badge>}
            <SecondCheck file={file} />
            {change && <Badge tone="neutral">{`Updated after ${change.by.split(" ")[0]}'s feedback`}</Badge>}
          </div>
        </>
      )}
    </header>
  );
}
