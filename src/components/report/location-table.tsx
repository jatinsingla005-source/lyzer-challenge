"use client";

import { type ReactNode, useState } from "react";
import { Button } from "../ui/button";

const SHOWN = 5;

/** The most valuable locations, and the rest when someone asks. */
export function LocationTable({ rows }: { rows: readonly ReactNode[] }) {
  const [all, setAll] = useState(false);
  return (
    <div className="grid justify-items-start gap-2">
      <div role="region" aria-label="Locations by value" tabIndex={0} className="w-full overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-ink-muted">
            <tr>
              {["Location", "Value", "Built", "Sprinklers"].map((title) => (
                <th key={title} scope="col" className="py-2 pr-4 font-normal">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{all ? rows : rows.slice(0, SHOWN)}</tbody>
        </table>
      </div>
      {rows.length > SHOWN && (
        <Button variant="quiet" className="px-0" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `All ${rows.length}`}
        </Button>
      )}
    </div>
  );
}
