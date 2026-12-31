import { changing, click, once, oneOf } from "@/server/api/route";
import { advanceRules, RULE_STEPS } from "@/server/rules/versions";

export const POST = changing(click, ({ db, person, params, body }) => {
  const step = oneOf(RULE_STEPS, params.step);
  return once({ db, person }, body.requestId, () => advanceRules(db, person, params.id!, step, body.requestId));
});
