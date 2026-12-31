import { dollarsFrom, wholeNumberFrom } from "./amounts";
import type { Guide, GuideChanges } from "./guide";

type EditableRule = keyof GuideChanges;
export interface RuleField {
  id: string;
  ruleId: EditableRule;
  value: string;
  label: string;
  kind: "dollars" | "number" | "states";
}

const field = (ruleId: EditableRule, value: string, label: string, kind: RuleField["kind"]): RuleField => ({ id: `${ruleId}.${value}`, ruleId, value, label, kind });

export const RULE_FIELDS: readonly { title: string; fields: readonly RuleField[] }[] = [
  {
    title: "What we cover",
    fields: [
      field("A01", "states", "Covered states", "states"),
      field("A03", "limitDollars", "Largest total insured value we cover", "dollars"),
    ],
  },
  {
    title: "What goes to a senior underwriter",
    fields: [
      field("R01", "limitDollars", "Total insured value above", "dollars"),
      field("R02", "limitDollars", "A single location above", "dollars"),
      field("R03", "limitDollars", "An open claim above", "dollars"),
    ],
  },
  {
    title: "What needs a closer look",
    fields: [
      field("J01", "maxAgeYears", "Building older than, in years", "number"),
      field("J01", "updateYears", "Unless it had a major update in the last, in years", "number"),
      field("J02", "claimLimit", "Number of claims that needs a closer look", "number"),
      field("J02", "limitDollars", "Total of claims that needs a closer look", "dollars"),
      field("J02", "years", "Years of claims to count", "number"),
      field("J03", "limitDollars", "Building value that should have sprinklers", "dollars"),
      field("J04", "minimumDollars", "Lowest building value per square foot", "dollars"),
      field("K01", "days", "Days to look back for the same business from another broker", "number"),
    ],
  },
];
const FIELDS = RULE_FIELDS.flatMap(({ fields }) => fields);

const valuesOf = (guide: Guide, ruleId: EditableRule) => guide.rules[ruleId].values as Record<string, unknown>;

/** The values in use, as a person would type them. */
export const currentTexts = (guide: Guide): Record<string, string> =>
  Object.fromEntries(
    FIELDS.map(({ id, ruleId, value, kind }) => {
      const current = valuesOf(guide, ruleId)[value];
      return [id, kind === "states" ? (current as string[]).join(", ") : kind === "dollars" ? (current as number).toLocaleString("en-US") : String(current)];
    }),
  );

function read(kind: RuleField["kind"], text: string): { value: unknown } | { error: string } {
  if (kind === "states") {
    const states = [...new Set(text.toUpperCase().split(/[\s,]+/).filter(Boolean))];
    if (states.length === 0) return { error: "Keep at least one state." };
    const wrong = states.find((state) => !/^[A-Z]{2}$/.test(state));
    return wrong ? { error: `"${wrong}" isn't a two-letter state code, such as OH.` } : { value: states };
  }
  const value = kind === "dollars" ? dollarsFrom(text) : wholeNumberFrom(text);
  return value === null ? { error: kind === "dollars" ? "Enter whole dollars above zero, such as 25,000,000." : "Enter a whole number above zero." } : { value };
}

/** Turns what was typed into changes, keeping only the rules that differ from the ones in use. */
export function readRuleForm(guide: Guide, texts: Record<string, string>): { changes: GuideChanges; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const rules: Record<string, Record<string, unknown>> = {};
  for (const { id, ruleId, value, kind } of FIELDS) {
    const result = read(kind, texts[id] ?? "");
    if ("error" in result) errors[id] = result.error;
    else (rules[ruleId] ??= { ...valuesOf(guide, ruleId) })[value] = result.value;
  }
  const changed = Object.entries(rules).filter(([ruleId, values]) => JSON.stringify(values) !== JSON.stringify(valuesOf(guide, ruleId as EditableRule)));
  return { changes: Object.fromEntries(changed) as GuideChanges, errors };
}
