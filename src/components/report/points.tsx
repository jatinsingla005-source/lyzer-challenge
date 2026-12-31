import type { Report } from "@/domain/report";
import type { Concern, FullView } from "@/domain/views";
import { AcknowledgeConcern } from "../file/forms";
import { Section } from "../file/parts";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { Said } from "./rows";

/** The concerns someone has to say they've read before they decide. */
export const seriousOf = ({ recommendation }: FullView) => (recommendation?.concerns ?? []).filter(({ severity }) => severity === "high");

function ConcernItem({ file, concern }: { file: FullView; concern: Concern }) {
  const { severity, title, text } = concern;
  return (
    <li className="grid gap-1 py-2">
      {title ? (
        <Said file={file} statement={concern} title={title}>
          {title}
          {severity === "high" && <span className="block text-ink-muted">{text}</span>}
        </Said>
      ) : (
        <Said file={file} statement={concern} />
      )}
      {severity === "high" && <Badge tone="bad">Serious</Badge>}
    </li>
  );
}

/** Beside the report, so they're in view whichever tab is open. */
export function SeriousConcerns({ file }: { file: FullView }) {
  const serious = seriousOf(file);
  const { recommendation } = file;
  if (!recommendation || !serious.length) return null;
  return (
    <Section title="Read this first" id="serious">
      <ul className="grid gap-4">
        {serious.map(({ id, title, text }) => (
          <li key={id} className="grid justify-items-start gap-2 text-sm">
            <p className="wrap-anywhere">
              {title && <span className="block font-medium">{title}</span>}
              {text}
            </p>
            {recommendation.acknowledged.includes(id) ? (
              <Badge tone="good">You acknowledged this</Badge>
            ) : (
              file.actions.includes("acknowledge_concern") && <AcknowledgeConcern file={file} recommendationId={recommendation.id} concernId={id} />
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Strengths({ file, strengths }: { file: FullView; strengths: Report["strengths"] }) {
  if (!strengths?.length) return null;
  return (
    <Card title="Strengths" id="strengths">
      <ul className="divide-y divide-line">
        {strengths.map((strength) => (
          <li key={strength.text} className="py-2">
            <Said file={file} statement={strength} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export const hasConcerns = ({ checks, concerns }: Report) => checks.length + concerns.length > 0;

/** Our own rules come first, because they decide what may happen next. */
function ConcernList({ file, report: { checks, concerns, moreConcerns } }: { file: FullView; report: Report }) {
  return (
    <>
      <ul className="divide-y divide-line">
        {checks.map(({ id, title, text, sources }) => (
          <li key={id} className="py-2">
            <Said file={file} statement={{ text, sources }} title={`Our rule: ${title}`}>
              {title}
            </Said>
          </li>
        ))}
        {concerns.map((concern) => (
          <ConcernItem key={concern.id} file={file} concern={concern} />
        ))}
      </ul>
      {moreConcerns.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer text-sm text-brand">{moreConcerns.length} minor</summary>
          <ul className="divide-y divide-line">
            {moreConcerns.map((concern) => (
              <ConcernItem key={concern.id} file={file} concern={concern} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export const Concerns = ({ file, report }: { file: FullView; report: Report }) =>
  hasConcerns(report) ? (
    <Card title="Concerns" id="concerns">
      <ConcernList file={file} report={report} />
    </Card>
  ) : null;
