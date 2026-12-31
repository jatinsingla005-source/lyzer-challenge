import { z } from "zod";
import { changing, once, requestId } from "@/server/api/route";
import { ACCESS_CHANGE_INPUT, requestAccessChange } from "@/server/people/manage";

/** Asks for a different role or limit. Nothing changes until someone else approves it. */
export const POST = changing(z.strictObject({ requestId, input: ACCESS_CHANGE_INPUT }), ({ db, person, params, body }) =>
  once({ db, person }, body.requestId, () => requestAccessChange(db, person, params.id!, body.input, body.requestId)),
);
