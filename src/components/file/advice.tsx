import clsx from "clsx";
import { Check, Circle, CircleDot } from "lucide-react";
import { AGENT_NAMES, ROLE_NAMES } from "@/domain/people";
import { formatDate } from "@/domain/dates";
import type { SimilarCase } from "@/domain/similar-cases";
import type { Status } from "@/domain/statuses";
import type { Concern, FullView, Recommendation } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import { Badge, type Tone } from "../ui/badge";
import { AcknowledgeConcern } from "./forms";
import { Section } from "./parts";
import { Sources } from "./sources";

const RECOMMENDED = { quote: "Quote", decline: "Decline", refer: `Refer to a ${ROLE_NAMES.senior_underwriter.toLowerCase()}` } as const;
const DECIDED = { quote: "Quoted", decline: "Declined", refer: "Referred" } as const;

/** Where a statement came from. The agents may point at a fact, a line, a check or a past case. */
export function Cited({ file, sources }: { file: FullView; sources: readonly string[] }) {
  const lines = sources.flatMap((source) => {
    const fact = file.facts.find(({ key }) => key === source);
    return fact ? ((fact.accepted ?? fact.values[0])?.sources ?? []) : [source];
  });
  const checks = file.rules.filter(({ ruleId }) => sources.includes(ruleId)).map(({ title }) => `Check: ${title}`);
  const cases = file.similarCases.filter(({ label }) => sources.includes(label)).map(({ insuredName }) => `Past case: ${insuredName}`);
  return (
    <span className="flex flex-wrap items-baseline gap-x-4 text-sm">
      <Sources file={file} sources={[...new Set(lines)]} />
      {[...checks, ...cases].map((label) => (
        <span key={label} className="text-ink-muted">
          {label}
        </span>
      ))}
    </span>
  );
}

const SEVERITY: Record<Concern["severity"], { label: string; tone: Tone }> = {
  high: { label: "Serious", tone: "bad" },
  medium: { label: "Worth checking", tone: "warn" },
  low: { label: "Minor", tone: "neutral" },
};

export function ConcernItem({ file, concern: { id, severity, title, text, sources } }: { file: FullView; concern: Concern }) {
  const { label, tone } = SEVERITY[severity];
  const { recommendation } = file;
  const acknowledged = recommendation!.acknowledged.includes(id);
  return (
    <li className="grid gap-1 py-3">
      <Badge tone={tone}>{label}</Badge>
      {title && <span className="font-medium wrap-anywhere">{title}</span>}
      <span className="wrap-anywhere">{text}</span>
      <Cited file={file} sources={sources} />
      {acknowledged && <Badge tone="good">You acknowledged this</Badge>}
      {severity === "high" && !acknowledged && file.actions.includes("acknowledge_concern") && (
        <AcknowledgeConcern file={file} recommendationId={recommendation!.id} concernId={id} />
      )}
    </li>
  );
}

const Reasons = ({ file, reasons }: { file: FullView; reasons: Recommendation["reasons"] }) => (
  <ul className="grid list-disc gap-3 pl-5">
    {reasons.map(({ text, sources }) => (
      <li key={text}>
        <span className="wrap-anywhere">{text}</span>
        <Cited file={file} sources={sources} />
      </li>
    ))}
  </ul>
);

/** The strongest reasons stay in view, so the decision below them does too. */
const REASONS_SHOWN = 2;

export function Advice({ file }: { file: FullView }) {
  const { recommendation } = file;
  if (!recommendation) return null;
  const first = recommendation.reasons.slice(0, REASONS_SHOWN);
  const rest = recommendation.reasons.slice(REASONS_SHOWN);
  return (
    <Section title="Agent recommends" id="advice">
      <p className="text-2xl font-semibold">{RECOMMENDED[recommendation.recommendation]}</p>
      {recommendation.recommendation === "refer" && file.status === "with_senior" && (
        <p>This has been done, so {file.people.senior} decides now. The agent doesn&apos;t say whether to quote or decline.</p>
      )}
      <h3 className="font-medium">Why</h3>
      <Reasons file={file} reasons={first} />
      {rest.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer">
            {rest.length} more {rest.length === 1 ? "reason" : "reasons"}
          </summary>
          <div className="pt-3">
            <Reasons file={file} reasons={rest} />
          </div>
        </details>
      )}
    </Section>
  );
}

const times = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

function Points({ points }: { points: { text: string; answer?: string }[] }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {points.map(({ text, answer }) => (
        <li key={text} className="grid gap-1 py-3">
          <span className="wrap-anywhere">{text}</span>
          {answer && <span className="text-sm text-ink-muted wrap-anywhere">The first agent answered: {answer}</span>}
        </li>
      ))}
    </ul>
  );
}

/** What the second agent made of the first one's work. */
export function SecondCheck({ file }: { file: FullView }) {
  const { recommendation } = file;
  if (!recommendation || recommendation.checker.status === "not_checked") return null;
  const { points } = recommendation.checker;
  const open = points.filter(({ agrees }) => !agrees);
  const settled = points.filter(({ agrees }) => agrees);
  return (
    <Section title={open.length ? `The checker disagreed on ${times(open.length, "point")}` : "The checker agreed"} id="checker">
      {!points.length && <p>A second AI agent compared every statement with its source and found nothing to change.</p>}
      {open.length > 0 && <Points points={open} />}
      {settled.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer">
            {times(settled.length, "point")} raised by the checker and dealt with
          </summary>
          <div className="pt-3">
            <Points points={settled} />
          </div>
        </details>
      )}
    </Section>
  );
}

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

export function SimilarCases({ file }: { file: FullView }) {
  const { similarCases } = file;
  return (
    <Section title={`Similar past cases (${similarCases.length})`} id="similar">
      {similarCases.length ? (
        <div className="divide-y divide-line border-y border-line">
          {similarCases.map((past) => (
            <SimilarCaseItem key={past.label} past={past} />
          ))}
        </div>
      ) : (
        <p>No past case is close enough to this one to be useful.</p>
      )}
    </Section>
  );
}

const STEPS = ["Received", "Prepared", "Checked", "Decision", "Recorded"] as const;
/** The step a file is on now. Everything before it is done. */
const AT: Partial<Record<Status, number>> = {
  received: 1,
  preparing: 1,
  failed: 1,
  needs_information: 1,
  waiting_for_broker: 1,
  compliance_hold: 2,
  ready_to_send: 3,
  with_underwriter: 3,
  with_senior: 3,
  decided: 5,
};

export function Progress({ file }: { file: FullView }) {
  const at = AT[file.status];
  if (at === undefined) return null;
  const yours = file.actions.includes("decline");
  return (
    <ol aria-label="Progress" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {STEPS.map((step, index) => {
        const Icon = index < at ? Check : index === at ? CircleDot : Circle;
        return (
          <li
            key={step}
            aria-current={index === at ? "step" : undefined}
            className={clsx("flex items-center gap-1.5", index === at ? "font-medium" : "text-ink-muted")}
          >
            <Icon aria-hidden className={clsx("size-4 shrink-0", index === at && "text-brand")} />
            {step === "Decision" && yours ? "Your decision" : step}
            {index < at && <span className="sr-only">, done</span>}
          </li>
        );
      })}
    </ol>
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
