import { reading } from "@/server/api/route";
import { listOtherEmails } from "@/server/files/sorting";

export const GET = reading(async ({ db, person }) => ({ emails: await listOtherEmails(db, person) }));
