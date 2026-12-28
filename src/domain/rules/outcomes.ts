import type { FactReader, RuleInput } from "../facts";
import type { RuleId, Settings } from "../guide";

/** `settled` is a contradiction that was found and then resolved. It counts as a pass. */
export type Outcome = "pass" | "fail" | "missing" | "settled";

/** `problems` lists the facts that caused a fail or are missing. */
export type Verdict = { outcome: Outcome; problems: string[] };

export type Rule<Id extends RuleId> = (
  facts: FactReader,
  settings: Settings<Id>,
  input: RuleInput,
) => Verdict;

export const pass: Verdict = { outcome: "pass", problems: [] };
export const fail = (...problems: string[]): Verdict => ({ outcome: "fail", problems });
export const missing = (...problems: string[]): Verdict => ({ outcome: "missing", problems });

/** A failure is certain whatever else is missing, so it comes first. */
export function combine(verdicts: readonly Verdict[]): Verdict {
  for (const outcome of ["fail", "missing", "settled"] as const) {
    const matching = verdicts.filter((verdict) => verdict.outcome === outcome);
    if (matching.length > 0) return { outcome, problems: [...new Set(matching.flatMap(({ problems }) => problems))] };
  }
  return pass;
}

export const locationKey = (number: number, field: string) => `location.${number}.${field}`;

/** Checks each location. A file with no locations is missing them. */
export function everyLocation(facts: FactReader, check: (number: number) => Verdict): Verdict {
  const locations = facts.locations();
  return locations.length === 0 ? missing("location.1.address") : combine(locations.map(check));
}
