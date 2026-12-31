import { changing, click, once, oneOf } from "@/server/api/route";
import { resolveAccessChange } from "@/server/people/manage";

export const POST = changing(click, ({ db, person, params, body }) => {
  const decision = oneOf(["approve", "reject"], params.decision);
  return once({ db, person }, body.requestId, () => resolveAccessChange(db, person, params.id!, decision, body.requestId));
});
