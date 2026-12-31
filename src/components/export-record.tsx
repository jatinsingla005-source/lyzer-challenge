"use client";

import { Problem, useRequest } from "./request";
import { Button } from "./ui/button";

/** Saves the full record as a file. Exporting is itself written into the record. */
export function ExportRecord({ id, reference }: { id: string; reference: string }) {
  const { send, running, problem } = useRequest();
  async function save() {
    const record = await send<object>("export", `submissions/${id}/audit/export`, {});
    if (!record) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `${reference}-record.json` }).click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="grid justify-items-start gap-1">
      <Button variant="secondary" pendingLabel={running ? "Exporting" : undefined} onClick={() => void save()}>
        Export this record
      </Button>
      <Problem>{problem}</Problem>
    </div>
  );
}
