import { reading } from "@/server/api/route";
import { readAudit } from "@/server/files/read";

export const GET = reading(async ({ db, person, params }) => ({ events: await readAudit(db, person, params.id!) }));
