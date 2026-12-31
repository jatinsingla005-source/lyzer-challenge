import { fullDollars } from "@/domain/labels";
import { NOT_FOUND, type ReportBuilding } from "@/domain/report";
import type { FullView } from "@/domain/views";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { SidePanel } from "../ui/dialog";
import { LocationTable } from "./location-table";
import { Rows } from "./rows";

const textOf = ({ rows }: ReportBuilding, label: string) => rows.find((row) => row.label === label)?.text ?? NOT_FOUND;

const EXTRA = ["Used for", "Size", "Alarms", "Fire service", "Neighbors"];

/** One building shows its details. Several become a table, and each row opens its own. */
export function Building({ file, buildings }: { file: FullView; buildings: readonly ReportBuilding[] }) {
  const [first, ...rest] = buildings;
  if (!first) return null;
  if (!rest.length) {
    return (
      <Card title="Building" id="building">
        <Rows file={file} rows={first.rows} extra={EXTRA} />
      </Card>
    );
  }
  return (
    <Card title="Buildings" id="building">
      <LocationTable
        rows={buildings.map((building) => {
          const { number, name, value, rows } = building;
          const flags = [...new Set(rows.flatMap(({ flag }) => flag ?? []))];
          return (
            <tr key={number} className="relative border-t border-line align-top hover:bg-canvas">
              <th scope="row" className="py-2 pr-4 font-normal">
                <SidePanel
                  title={name}
                  trigger={
                    <button type="button" className="text-left font-medium text-brand outline-none after:absolute after:inset-0 after:rounded focus-visible:after:outline-2 focus-visible:after:outline-brand">
                      {name}
                    </button>
                  }
                >
                  <Rows file={file} rows={rows} />
                </SidePanel>
                {flags.length > 0 && (
                  <span className="grid gap-1 pt-1">
                    {flags.map((flag) => (
                      <Badge key={flag} tone="warn">
                        {flag}
                      </Badge>
                    ))}
                  </span>
                )}
              </th>
              <td className="py-2 pr-4">{value === null ? NOT_FOUND : fullDollars(value)}</td>
              <td className="py-2 pr-4">{textOf(building, "Built")}</td>
              <td className="py-2">{textOf(building, "Sprinklers")}</td>
            </tr>
          );
        })}
      />
    </Card>
  );
}
