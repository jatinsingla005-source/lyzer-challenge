import clsx from "clsx";
import type { ReportFigure } from "@/domain/report";
import type { FullView } from "@/domain/views";
import { Badge } from "../ui/badge";
import { Proven } from "./evidence";
import { proofOf } from "./rows";

/** The numbers an underwriter looks at first. */
export function KeyFigures({ file, figures }: { file: FullView; figures: readonly ReportFigure[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line xl:grid-cols-4">
      {figures.map((figure) => {
        const { label, text, state, flag } = figure;
        return (
          <div key={label} className="relative grid content-start gap-1 bg-surface p-4 has-[button]:hover:bg-canvas">
            <dt className="text-sm text-ink-muted">{label}</dt>
            <dd className={clsx("wrap-anywhere", state === "missing" ? "text-ink-muted" : "text-xl font-semibold")}>
              <Proven fileId={file.id} title={label} name={`${label}: ${text}`} proof={proofOf(file, figure)} arrow={false}>
                {text}
              </Proven>
            </dd>
            {flag && (
              <dd>
                <Badge tone="warn">{flag}</Badge>
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
