import type { Report } from "@/domain/report";
import type { FullView } from "@/domain/views";
import { Sources } from "../file/sources";
import { Card } from "../ui/card";
import { Proven } from "./evidence";
import { proofOf, Rows, Said } from "./rows";

export const Terms = ({ file, terms }: { file: FullView; terms: Report["terms"] }) => (
  <Card title="Terms wanted" id="terms">
    <Rows file={file} rows={terms} />
  </Card>
);

export const Disaster = ({ file, report: { disaster, disasterNote } }: { file: FullView; report: Report }) => (
  <Card title="Disaster risk" id="disaster">
    {disasterNote && <Said file={file} statement={disasterNote} />}
    <Rows file={file} rows={disaster} />
    <p className="text-sm text-ink-muted">Not checked against a flood map.</p>
  </Card>
);

export function WorstCase({ file, worstCase }: { file: FullView; worstCase: Report["worstCase"] }) {
  return (
    <Card title="Worst-case loss" id="worst-case">
      {worstCase ? (
        <div className="relative grid gap-1 rounded hover:bg-canvas">
          <Proven fileId={file.id} title={worstCase.label} name={`${worstCase.label}: ${worstCase.text}`} proof={proofOf(file, worstCase)} className="text-xl font-semibold">
            {worstCase.text}
          </Proven>
          <p className="text-sm text-ink-muted">{worstCase.note}, without business income.</p>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">This needs the value of every location.</p>
      )}
    </Card>
  );
}

/** What the report was made without. */
export function Missing({ file: { gaps, missing } }: { file: FullView }) {
  const lines = [...gaps.map(({ text }) => text), ...missing.map(({ text }) => text)];
  if (!lines.length) return null;
  return (
    <Card title="Missing details" id="missing">
      <ul className="grid list-disc gap-1 pl-5 text-sm">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Card>
  );
}

/** What the Reader wasn't sure of. Text that tried to instruct the agents is never folded away. */
export function Noticed({ file }: { file: FullView }) {
  const { reading } = file;
  if (!reading || file.byHand) return null;
  const { unclear, instructions } = reading;
  if (!unclear.length && !instructions.length) return null;
  return (
    <Card title="Worth a look" id="noticed">
      {instructions.map(({ source, text }) => (
        <p key={source} className="text-sm">
          A document contains text that tries to tell the AI what to do. It was ignored: “{text}” <Sources file={file} sources={[source]} />
        </p>
      ))}
      {unclear.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer text-sm text-brand">{unclear.length === 1 ? "1 note from the papers" : `${unclear.length} notes from the papers`}</summary>
          <ul className="divide-y divide-line text-sm">
            {unclear.map(({ source, text }) => (
              <li key={source} className="py-2">
                {text} <Sources file={file} sources={[source]} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
