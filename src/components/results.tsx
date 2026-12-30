import { CAPACITY, capacityRows } from "@/domain/capacity";
import { STATUS_NAMES, STATUSES } from "@/domain/statuses";
import type { SavedRun } from "@/evals/run";
import type { teamResults } from "@/server/results";
import { Accuracy } from "./accuracy";
import { Table, TableCell, TableHeader, TableRow } from "./ui/table";
import { Tabs } from "./ui/tabs";

type Results = Awaited<ReturnType<typeof teamResults>>;

function workingTime(minutes: number): string {
  if (minutes < 1) return "Under a minute";
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const hours = Math.round(minutes / 6) / 10;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}
const shortTime = (minutes: number) => (minutes < 1 ? "Under a minute" : `${(Math.round(minutes * 10) / 10).toLocaleString("en-US")} minutes`);

const NOT_YET = "Not measured yet";

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="grid content-start gap-1 border-t border-line pt-3">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className={value === NOT_YET ? "min-h-9 pt-1" : "text-2xl font-semibold tabular-nums"}>{value}</dd>
      <dd className="text-sm text-ink-muted">{note}</dd>
    </div>
  );
}

function Performance({ results }: { results: Results }) {
  const { firstResponseMinutes, decisionMinutes, comparedWithAgent, differedFromAgent, agentCostDollars, files } = results;
  const rows = capacityRows(decisionMinutes);
  return (
    <div className="grid gap-10">
      <p className="max-w-prose">
        This is demo data from the sample submissions, so it shows what the product measures, not how Tarnfield performs. Times are for the whole team, never for one person.
      </p>
      <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        <Figure
          label="First response to the broker"
          value={firstResponseMinutes === null ? NOT_YET : workingTime(firstResponseMinutes)}
          note="Average working time until we ask a question or give an answer"
        />
        <Figure
          label="Time to decide"
          value={decisionMinutes === null ? NOT_YET : shortTime(decisionMinutes)}
          note="Average time spent on a file. Time away from the screen isn't counted"
        />
        <Figure
          label="Decided differently from the AI"
          value={comparedWithAgent === 0 ? NOT_YET : `${differedFromAgent} of ${comparedWithAgent}`}
          note="People are free to disagree. Decisions the AI passed to a senior underwriter aren't counted"
        />
        <Figure
          label="Cost of the AI agents"
          value={agentCostDollars.toLocaleString("en-US", { style: "currency", currency: "USD" })}
          note="The first reading of a sample was paid for once, and isn't counted again here"
        />
      </dl>
      <section aria-labelledby="capacity" className="grid max-w-3xl gap-3">
        <h2 id="capacity" className="text-xl font-semibold">
          People needed for {CAPACITY.submissionsAMonth.toLocaleString("en-US")} submissions a month
        </h2>
        <p className="max-w-prose">This is about capacity: how many more submissions the same team can answer. It isn&apos;t a plan to cut jobs.</p>
        <Table caption="People needed, by the time a person spends on each file">
          <thead>
            <tr>
              <TableHeader>Time on each file</TableHeader>
              <TableHeader className="text-right">People needed</TableHeader>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ minutes, people, measured }) => (
              <TableRow key={minutes}>
                <TableCell>
                  {minutes} minutes
                  {measured && <span className="text-ink-muted"> (measured in this demo, rounded)</span>}
                </TableCell>
                <TableCell className="text-right">{people}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
        {decisionMinutes !== null && !rows.some(({ measured }) => measured) && (
          <p className="max-w-prose text-sm">The time measured in this demo isn&apos;t used here. A few quick clicks say nothing about real files.</p>
        )}
        <p className="max-w-prose text-sm text-ink-muted">
          Assumes {CAPACITY.hoursAMonth} working hours a month, with {CAPACITY.shareOnNewSubmissions * 100}% spent on new submissions. It leaves out pricing and the full quote,
          which happen outside this product, and cover for holidays and sickness.
        </p>
      </section>
      <section aria-labelledby="volume" className="grid max-w-3xl gap-3">
        <h2 id="volume" className="text-xl font-semibold">
          Where submissions are
        </h2>
        <Table caption="Submissions by status">
          <thead>
            <tr>
              <TableHeader>Status</TableHeader>
              <TableHeader className="text-right">Submissions</TableHeader>
            </tr>
          </thead>
          <tbody>
            {STATUSES.filter((status) => (files[status] ?? 0) > 0).map((status) => (
              <TableRow key={status}>
                <TableCell>{STATUS_NAMES[status]}</TableCell>
                <TableCell className="text-right">{files[status]}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </section>
    </div>
  );
}

export function ResultsView({ results, runs }: { results: Results; runs: readonly SavedRun[] }) {
  return (
    <Tabs
      label="Results"
      defaultValue="performance"
      tabs={[
        { value: "performance", label: "Performance", content: <Performance results={results} /> },
        { value: "accuracy", label: "Accuracy", content: <Accuracy runs={runs} /> },
      ]}
    />
  );
}
