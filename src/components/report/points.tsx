import type { Report } from "@/domain/report";
import type { Concern, FullView } from "@/domain/views";
import { AcknowledgeConcern } from "../file/forms";
import { Section } from "../file/parts";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { Said } from "./rows";

function ConcernItem({ file, concern }: { file: FullView; concern: Concern }) {
  const { id, severity, title, text } = concern;
  const recommendation = file.recommendation!;
  const read = recommendation.acknowledged.includes(id);
  return (
    <li className="grid gap-2 py-3">
      {severity === "high" && <Badge tone="bad">Serious</Badge>}
      {title ? (
        <Said file={file} statement={concern} title={title}>
          <span className="font-medium">{title}</span>
          {severity === "high" && <span className="block">{text}</span>}
        </Said>
      ) : (
        <Said file={file} statement={concern} />
      )}
      {read && <Badge tone="good">You acknowledged this</Badge>}
      {severity === "high" && !read && file.actions.includes("acknowledge_concern") && <AcknowledgeConcern file={file} recommendationId={recommendation.id} concernId={id} />}
    </li>
  );
}

export function Strengths({ file, strengths }: { file: FullView; strengths: Report["strengths"] }) {
  if (!strengths?.length) return null;
  return (
    <Card title="Strengths" id="strengths">
      <ul className="divide-y divide-line">
        {strengths.map((strength) => (
          <li key={strength.text} className="py-3">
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
          <li key={id} className="grid gap-2 py-3">
            <Said file={file} statement={{ text, sources }} title={`Our rule: ${title}`}>
              <span className="font-medium">{title}</span>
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

/** The same concerns beside the report, for the person who has to weigh them. */
export const CheckFirst = ({ file, report }: { file: FullView; report: Report }) =>
  hasConcerns(report) ? (
    <Section title="Check before you decide" id="check">
      <ConcernList file={file} report={report} />
    </Section>
  ) : null;
