import { AGENT_NAMES } from "@/domain/people";
import { formatDate } from "@/domain/dates";
import type { SimilarCase } from "@/domain/similar-cases";
import type { FullView } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";

const DECIDED = { quote: "Quoted", decline: "Declined", refer: "Referred" } as const;

/** Even the closest case isn't the same one, so its nearest figures are shown side by side. */
const differs = ({ differences, matches }: SimilarCase) =>
  differences.length ? differences.join(". ") : ["Only in the detail", ...matches.filter((match) => match.includes(" here, "))].join(". ");

function SimilarCaseItem({ past }: { past: SimilarCase }) {
  const { insuredName, operations, decision, decidedOn, reason, conditions, whatHappenedNext, matches } = past;
  return (
    <details className="py-3">
      <summary className="min-h-6 cursor-pointer">
        <span className="font-medium">{insuredName}</span> · {DECIDED[decision]} · {formatDate(decidedOn)}
        <span className="block pl-4 text-sm">
          <span className="text-ink-muted">How it differs:</span> {differs(past)}
        </span>
      </summary>
      <dl className="grid gap-3 pt-3 pl-4 text-sm">
        {(
          [
            ["What they do", operations],
            ["What is alike", matches.join(". ")],
            ["Why it was decided", reason],
            ["Conditions", conditions],
            ["What happened next", whatHappenedNext],
          ] as const
        ).map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt className="text-ink-muted">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
    </details>
  );
}

export function SimilarCases({ file: { similarCases } }: { file: FullView }) {
  if (!similarCases.length) return <p>No past case is close enough to this one to be useful.</p>;
  return (
    <div className="divide-y divide-line">
      {similarCases.map((past) => (
        <SimilarCaseItem key={past.label} past={past} />
      ))}
    </div>
  );
}

/** What the agents did, in order. Only the compliance lead also gets what each tool was given and gave back. */
export function AgentActivity({ file }: { file: FullView }) {
  if (!file.activity.length) return <p className="text-ink-muted">The AI agents haven&apos;t worked on this file.</p>;
  return (
    <ol className="grid gap-3">
      {file.activity.map(({ id, agent, title, at, details }) => (
        <li key={id} className="grid gap-0.5 border-l-2 border-line pl-4 text-sm">
          <p className="font-medium wrap-anywhere">{title}</p>
          <p className="text-ink-muted">
            {formatMoment(at)} · {AGENT_NAMES[agent] ?? agent}
          </p>
          {details !== undefined && (
            <details>
              <summary className="min-h-6 cursor-pointer">Full details</summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded border border-line bg-canvas p-3 text-sm whitespace-pre-wrap wrap-anywhere" tabIndex={0}>
                {JSON.stringify(details, null, 2)}
              </pre>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The step the agents have just finished, while they're still working. */
export const latestStep = (file: FullView) => file.activity.at(-1)?.title;
