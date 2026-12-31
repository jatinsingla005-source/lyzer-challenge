import { changing, click, once } from "@/server/api/route";
import { deactivate } from "@/server/people/manage";

export const POST = changing(click, ({ db, person, params, body }) =>
  once({ db, person }, body.requestId, () => deactivate(db, person, params.id!, body.requestId)),
);
