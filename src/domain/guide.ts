import { z } from "zod";
import { isoDate } from "./dates";

const dollars = z.int("Use whole dollars.").positive("Use an amount above zero.");
const count = z.int("Use a whole number.").positive("Use a number above zero.");
const stateCodes = z.array(z.string().regex(/^[A-Z]{2}$/, "Use two-letter state codes, such as OH.")).min(1, "Keep at least one state.");
const factKeys = z.array(z.string().min(1)).min(1);

function rule<Values extends z.ZodRawShape>(values: Values) {
  return z.strictObject({
    title: z.string().min(1),
    /** Plain English. `{name}` is replaced by the value, so the words can't go out of date. */
    explanation: z.string().min(1),
    values: z.strictObject(values),
  });
}

/** One kind of excluded business. A business matches when it has a word starting with one term from every group. */
const excludedBusiness = z.strictObject({
  label: z.string().min(1),
  words: z.array(z.array(z.string().regex(/^[a-z]+$/)).min(1)).min(1),
});

export const guideSchema = z.strictObject({
  name: z.string().min(1),
  version: z.int().positive(),
  effectiveFrom: isoDate,
  rules: z.strictObject({
    C01: rule({ needed: factKeys }),
    C02: rule({ needed: factKeys }),
    C03: rule({ needed: factKeys }),
    C04: rule({ neededPerLocation: factKeys }),
    C05: rule({ historyYears: count, maxAgeDays: count }),
    X01: rule({}),
    X02: rule({}),
    X03: rule({}),
    X04: rule({}),
    A01: rule({ states: stateCodes }),
    A02: rule({ excluded: z.array(excludedBusiness).min(1) }),
    A03: rule({ limitDollars: dollars }),
    R01: rule({ limitDollars: dollars }),
    R02: rule({ limitDollars: dollars }),
    R03: rule({ limitDollars: dollars }),
    J01: rule({ maxAgeYears: count, updateYears: count }),
    J02: rule({ years: count, claimLimit: count, limitDollars: dollars }),
    J03: rule({ limitDollars: dollars }),
    J04: rule({ minimumDollars: dollars }),
    K01: rule({ days: count }),
    K02: rule({}),
    K03: rule({}),
  }),
});
export type Guide = z.infer<typeof guideSchema>;
export type RuleId = keyof Guide["rules"];
export const RULE_IDS = Object.keys(guideSchema.shape.rules.shape) as RuleId[];

export type RuleCategory = "completeness" | "contradiction" | "appetite" | "referral" | "judgment" | "clearance";
const CATEGORIES: Record<string, RuleCategory> = {
  C: "completeness",
  X: "contradiction",
  A: "appetite",
  R: "referral",
  J: "judgment",
  K: "clearance",
};
export const categoryOf = (id: RuleId): RuleCategory => CATEGORIES[id[0]!]!;

export const formatDollars = (amount: number) =>
  amount >= 1_000_000 && amount % 100_000 === 0
    ? `$${amount / 1_000_000}m`
    : `$${amount.toLocaleString("en-US")}`;

function formatGuideValue(name: string, value: unknown): string {
  if (typeof value === "number") return name.endsWith("Dollars") ? formatDollars(value) : String(value);
  const items = (value as (string | { label: string })[]).map((item) => (typeof item === "string" ? item : item.label));
  return items.length === 1 ? items[0]! : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/** The rule's explanation with its current values filled in. */
export function explainRule(guide: Guide, id: RuleId): string {
  const { explanation, values } = guide.rules[id];
  return explanation.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = (values as Record<string, unknown>)[name];
    return value === undefined ? placeholder : formatGuideValue(name, value);
  });
}

const { A01, A03, R01, R02, R03, J01, J02, J03, J04, K01 } = guideSchema.shape.rules.shape;

/** The values people can change in the product. Which facts a file needs, and the word lists, change only with a release. */
export const guideChangesSchema = z
  .strictObject({
    A01: A01.shape.values,
    A03: A03.shape.values,
    R01: R01.shape.values,
    R02: R02.shape.values,
    R03: R03.shape.values,
    J01: J01.shape.values,
    J02: J02.shape.values,
    J03: J03.shape.values,
    J04: J04.shape.values,
    K01: K01.shape.values,
  })
  .partial()
  .refine((changes) => Object.values(changes).some(Boolean), "Change at least one value.");
export type GuideChanges = z.output<typeof guideChangesSchema>;

/** The guide with new values. Titles and explanations stay, and show the new values by themselves. */
export function changeGuide(guide: Guide, changes: GuideChanges): Guide {
  const rules: Record<string, unknown> = { ...guide.rules };
  for (const [id, values] of Object.entries(changes)) {
    if (values) rules[id] = { ...guide.rules[id as RuleId], values };
  }
  return guideSchema.parse({ ...guide, rules });
}

export interface ValueChange {
  ruleId: RuleId;
  title: string;
  before: string;
  after: string;
}

/** What's different between two versions, in the words people read. */
export const guideDifferences = (before: Guide, after: Guide): ValueChange[] =>
  RULE_IDS.map((ruleId) => ({
    ruleId,
    title: after.rules[ruleId].title,
    before: explainRule(before, ruleId),
    after: explainRule(after, ruleId),
  })).filter((change) => change.before !== change.after);
