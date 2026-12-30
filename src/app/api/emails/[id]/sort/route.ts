import { z } from "zod";
import { changing, once, requestId } from "@/server/api/route";
import { SORT_INPUT, sortEmail } from "@/server/files/sorting";

export const POST = changing(z.strictObject({ requestId, input: SORT_INPUT }), ({ db, person, params, body }) =>
  once({ db, person }, body.requestId, () => sortEmail(db, person, params.id!, body.input, body.requestId)),
);
