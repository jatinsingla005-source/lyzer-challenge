import { z } from "zod";
import { changing, once, reading, requestId } from "@/server/api/route";
import { DRAFT_INPUT, draftRules, listRules } from "@/server/rules/versions";

export const GET = reading(({ db, person }) => listRules(db, person));

export const POST = changing(z.strictObject({ requestId, input: DRAFT_INPUT }), ({ db, person, body }) =>
  once({ db, person }, body.requestId, () => draftRules(db, person, body.input, body.requestId)),
);
