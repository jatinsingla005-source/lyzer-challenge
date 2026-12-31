import clsx from "clsx";
import { fullDollars } from "@/domain/labels";
import type { Report } from "@/domain/report";
import type { PolicyYear } from "@/domain/report-figures";
import type { FullView } from "@/domain/views";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { evidenceOf } from "@/domain/evidence";
import { Proven } from "./evidence";
import { Said } from "./rows";

const SERIES = [
  { name: "Premium", color: "bg-chart-soft" },
  { name: "Claims", color: "bg-brand" },
] as const;

/** A table drawn as bars, so every value can be read and heard. Both bars share one scale. */
function Chart({ years }: { years: readonly PolicyYear[] }) {
  const most = Math.max(...years.flatMap(({ premium, claims }) => [premium ?? 0, claims ?? 0]), 1);
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Premium and claims for each policy year</caption>
      <thead>
        <tr className="text-left text-ink-muted">
          <th scope="col" className="w-16 font-normal">
            <span className="sr-only">Year</span>
          </th>
          <th scope="col" className="pb-2 font-normal">
            <span className="flex gap-4">
              {SERIES.map(({ name, color }) => (
                <span key={name} className="flex items-center gap-1.5">
                  <span aria-hidden className={clsx("size-3 rounded-full", color)} />
                  {name}
                </span>
              ))}
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        {years.map(({ start, year, premium, claims, running }) => (
          <tr key={start}>
            <th scope="row" className="py-1.5 pr-3 text-left align-middle font-normal">
              {year}
              {running && <span className="block text-ink-muted">so far</span>}
            </th>
            <td className="py-1.5">
              {SERIES.map(({ name, color }) => {
                const amount = (name === "Premium" ? premium : claims) ?? 0;
                return (
                  <span key={name} className="flex items-center gap-2">
                    <span aria-hidden className="flex-1">
                      <span className={clsx("block h-3 rounded-r", color)} style={{ width: `${(amount / most) * 100}%` }} />
                    </span>
                    <span className="w-20 shrink-0 text-right">
                      <span className="sr-only">{name} </span>
                      {fullDollars(amount)}
                    </span>
                  </span>
                );
              })}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function List({ file, claims }: { file: FullView; claims: Report["claims"]["list"] }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {claims.map(({ id, date, amount, open, text, place, sources }) => (
        <li key={id} className="relative grid gap-1 py-2 has-[button]:hover:bg-canvas">
          <Proven fileId={file.id} title={`Claim for ${amount}`} proof={evidenceOf(file, sources)}>
            <span className="font-medium">{amount}</span> <span className="text-ink-muted">{[date ?? "Date not known", place].filter(Boolean).join(" · ")}</span>
            <span className="block">{text}</span>
          </Proven>
          {open && <Badge tone="warn">Still open</Badge>}
        </li>
      ))}
    </ul>
  );
}

export function Claims({ file, claims: { years, list, none, pattern } }: { file: FullView; claims: Report["claims"] }) {
  return (
    <Card title={years ? "Claims against premium" : "Claims"} id="claims">
      {none && <p className="text-sm">{none}</p>}
      {pattern && <Said file={file} statement={pattern} />}
      {years && <Chart years={years} />}
      {list.length > 0 &&
        (years ? (
          <details>
            <summary className="min-h-6 cursor-pointer text-sm text-brand">{list.length === 1 ? "The claim" : `All ${list.length} claims`}</summary>
            <List file={file} claims={list} />
          </details>
        ) : (
          <List file={file} claims={list} />
        ))}
    </Card>
  );
}
