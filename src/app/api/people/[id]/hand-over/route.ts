import { changing, click, once } from "@/server/api/route";
import { handOver } from "@/server/people/manage";

export const POST = changing(click, ({ db, person, params, body }) =>
  once({ db, person }, body.requestId, () => handOver(db, person, params.id!, body.requestId)),
);
