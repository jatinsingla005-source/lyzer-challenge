import type { ReactNode } from "react";
import { evidenceOf } from "@/domain/evidence";
import { mayFold, type ReportFigure, type ReportRow } from "@/domain/report";
import type { FullView, Statement } from "@/domain/views";
import { Badge } from "../ui/badge";
import { type Proof, Proven } from "./evidence";

/** What a figure opens: how it was worked out, and each number behind it. */
export const proofOf = (file: FullView, { how, inputs, sources }: ReportFigure): Proof =>
  how
    ? { documents: [], others: [], how, inputs: inputs.map(({ label, text, sources: from }) => ({ label, text, documents: evidenceOf(file, from).documents })) }
    : evidenceOf(file, sources);

/** `extra` rows wait under "More". One with a real problem is never folded away. */
export function Rows({ file, rows, extra = [] }: { file: FullView; rows: readonly ReportRow[]; extra?: readonly string[] }) {
  const folded = rows.filter((row) => mayFold(row) && extra.includes(row.label));
  if (folded.length) {
    return (
      <>
        <Rows file={file} rows={rows.filter((row) => !folded.includes(row))} />
        <details>
          <summary className="min-h-6 cursor-pointer text-sm text-brand">More</summary>
          <Rows file={file} rows={folded} />
        </details>
      </>
    );
  }
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map(({ label, text, state, sources, flag }) => (
        <div key={label} className="relative grid gap-x-4 gap-y-1 py-2 has-[button]:hover:bg-canvas sm:grid-cols-[7rem_1fr]">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="grid gap-1">
            <Proven fileId={file.id} title={label} name={`${label}: ${text}`} proof={evidenceOf(file, sources)} className={state === "missing" ? "text-ink-muted" : "wrap-anywhere"}>
              {text}
            </Proven>
            {flag && <Badge tone="warn">{flag}</Badge>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A sentence an agent wrote. Clicking it shows what it rests on, and the sentence itself when only its title is in view. */
export function Said({ file, statement: { text, sources }, title, children }: { file: FullView; statement: Statement; title?: string; children?: ReactNode }) {
  return (
    <div className="relative rounded text-sm hover:bg-canvas">
      <Proven fileId={file.id} title={title ?? "Where this comes from"} proof={{ ...evidenceOf(file, sources), how: title ? text : null }} className="wrap-anywhere">
        {children ?? text}
      </Proven>
    </div>
  );
}
