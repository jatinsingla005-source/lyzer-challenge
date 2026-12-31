import { type Fact, openFacts } from "../facts";
import { categoryOf, RULE_IDS, type RuleId } from "../guide";
import { A01, A02, A03, R01, R02, R03 } from "./appetite";
import { K01, K02, K03 } from "./clearance";
import { C01, C02, C03, C04, C05 } from "./completeness";
import { X01, X02, X03, X04 } from "./contradictions";
import { J01, J02, J03, J04 } from "./judgment";
import type { Rule, RuleContext, RuleResult } from "./types";

export type { Outcome, RuleContext, RuleResult } from "./types";

const RULES: Record<RuleId, Rule> = {
  C01, C02, C03, C04, C05,
  X01, X02, X03, X04,
  A01, A02, A03,
  R01, R02, R03,
  J01, J02, J03, J04,
  K01, K02, K03,
};

export function runRules(facts: readonly Fact[], context: RuleContext): RuleResult[] {
  const book = openFacts(facts);
  return RULE_IDS.map((ruleId) => {
    const check = RULES[ruleId](book, context);
    const settled =
      check.outcome === "pass" && categoryOf(ruleId) === "contradiction" && check.factsUsed.some((key) => book.settled(key));
    return { ruleId, ...check, settled };
  });
}
