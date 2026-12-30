import { changing, click, once } from "@/server/api/route";
import { reactivate } from "@/server/people/manage";

export const POST = changing(click, ({ db, person, params, body }) =>
  once({ db, person }, body.requestId, () => reactivate(db, person, params.id!, body.requestId)),
);
