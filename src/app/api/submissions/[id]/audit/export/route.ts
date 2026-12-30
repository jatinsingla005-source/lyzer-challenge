import { z } from "zod";
import { changing } from "@/server/api/route";
import { product } from "@/config/product";
import { checkChain } from "@/server/audit";
import { readAudit } from "@/server/files/read";

/** Changes something, because exporting a record is itself recorded. */
export const POST = changing(z.strictObject({}), async ({ db, person, params }) => {
  const events = await readAudit(db, person, params.id!, "export_audit");
  return {
    from: product.fullName,
    exportedBy: person.name,
    exportedAt: new Date().toISOString(),
    submissionId: params.id,
    record: await checkChain(db, person.workspaceId),
    events,
  };
});
