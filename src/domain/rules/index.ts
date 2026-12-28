import { FactReader, type RuleInput } from "../facts";
import { ruleIds, type Guide, type RuleId } from "../guide";
import { A01, A02, A03 } from "./appetite";
import { K01, K02, K03 } from "./clearance";
import { C01, C02, C03, C04, C05 } from "./completeness";
import { X01, X02, X03, X04 } from "./contradictions";
import { J01, J02, J03, J04 } from "./judgment";
import type { Outcome, Rule, Verdict } from "./outcomes";
import { R01, R02, R03 } from "./referral";

export type { Outcome } from "./outcomes";

export type RuleResult = { ruleId: RuleId; outcome: Outcome; factsUsed: string[]; problems: string[] };

const rules: { [Id in RuleId]: Rule<Id> } = {
  C01, C02, C03, C04, C05,
  X01, X02, X03, X04,
  A01, A02, A03,
  R01, R02, R03,
  J01, J02, J03, J04,
  K01, K02, K03,
};

function runRule<Id extends RuleId>(ruleId: Id, input: RuleInput, guide: Guide): RuleResult {
  const facts = new FactReader(input);
  const rule: Rule<Id> = rules[ruleId];
  const verdict: Verdict = rule(facts, guide.rules[ruleId].settings, input);
  return { ruleId, ...verdict, factsUsed: facts.used };
}

/** Runs every rule in the guide. The same facts and guide always give the same results. */
export const runRules = (input: RuleInput, guide: Guide): RuleResult[] =>
  ruleIds.map((ruleId) => runRule(ruleId, input, guide));
