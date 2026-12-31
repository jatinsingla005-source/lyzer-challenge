import type { IsoDate } from "../dates";
import type { FactBook } from "../facts";
import type { Guide, RuleId } from "../guide";
import type { Registers } from "../registers";

/** "missing" means the rule can't be judged yet, because a fact is absent or disputed. */
export type Outcome = "pass" | "fail" | "missing";

export interface RuleResult {
  ruleId: RuleId;
  outcome: Outcome;
  /** Passed only because a contradiction was settled. Both values stay visible. */
  settled: boolean;
  factsUsed: string[];
  /** The facts that caused a fail or a missing result. */
  problems: string[];
}

export interface RuleContext {
  guide: Guide;
  /** Rules never read the clock. Dates are judged from the day the submission arrived. */
  asOf: IsoDate;
  brokerFirm: string;
  registers: Registers;
}

export type Check = Omit<RuleResult, "ruleId" | "settled">;
export type Rule = (facts: FactBook, context: RuleContext) => Check;

/** One test of one thing, such as one location. Undefined means it can't be judged yet. */
export interface Part {
  keys: string[];
  passes: boolean | undefined;
}

/**
 * A known failure counts even when other details are missing, so a submission that's
 * clearly outside appetite isn't held up. No parts at all means nothing could be checked.
 */
export function combine(parts: Part[], keysWhenEmpty: string[] = []): Check {
  const failed = parts.filter(({ passes }) => passes === false);
  const unknown = parts.filter(({ passes }) => passes === undefined);
  const outcome = failed.length ? "fail" : unknown.length || !parts.length ? "missing" : "pass";
  const unique = (list: Part[]) => [...new Set(list.flatMap(({ keys }) => keys))];
  return {
    outcome,
    factsUsed: parts.length ? unique(parts) : keysWhenEmpty,
    problems: parts.length ? unique(failed.length ? failed : unknown) : keysWhenEmpty,
  };
}

/** Undefined stays undefined, so a missing fact is never mistaken for a pass or a fail. */
export const when = <T>(value: T | undefined, test: (value: T) => boolean) =>
  value === undefined ? undefined : test(value);
