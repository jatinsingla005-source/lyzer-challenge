import { z } from "zod";

const positive = z.number().positive();
const wholeNumber = z.number().int().positive();
const none = z.strictObject({});

function rule<S extends z.ZodRawShape>(settings: z.ZodObject<S>) {
  return z.strictObject({ title: z.string().min(1), explanation: z.string().min(1), settings });
}
const noSettings = rule(none);
const maximum = rule(z.strictObject({ max: positive }));

/** `name` is shown to people. The business is excluded when it matches a word from every list. */
const excludedBusiness = z.strictObject({
  name: z.string().min(1),
  words: z.array(z.array(z.string().min(1)).min(1)).min(1),
});

export const guideSchema = z.strictObject({
  version: wholeNumber,
  rules: z.strictObject({
    C01: noSettings,
    C02: noSettings,
    C03: noSettings,
    C04: noSettings,
    C05: rule(z.strictObject({ years: wholeNumber, maxAgeDays: wholeNumber })),
    X01: noSettings,
    X02: rule(z.strictObject({ years: wholeNumber })),
    X03: noSettings,
    X04: noSettings,
    A01: rule(z.strictObject({ states: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1) })),
    A02: rule(z.strictObject({ excluded: z.array(excludedBusiness).min(1) })),
    A03: maximum,
    R01: maximum,
    R02: maximum,
    R03: maximum,
    J01: rule(z.strictObject({ maxAgeYears: wholeNumber, updatedWithinYears: wholeNumber })),
    J02: rule(z.strictObject({ years: wholeNumber, fewerThan: wholeNumber, totalUnder: positive })),
    J03: rule(z.strictObject({ sprinklersAbove: positive })),
    J04: rule(z.strictObject({ minPerSquareFoot: positive })),
    K01: rule(z.strictObject({ days: wholeNumber })),
    K02: noSettings,
    K03: noSettings,
  }),
});

export type Guide = z.infer<typeof guideSchema>;
export type RuleId = keyof Guide["rules"];
export type Settings<Id extends RuleId> = Guide["rules"][Id]["settings"];

export const ruleIds: readonly RuleId[] = guideSchema.shape.rules.keyof().options;

export type RuleKind = "completeness" | "contradiction" | "appetite" | "referral" | "judgment" | "clearance";
const kinds: Record<string, RuleKind> = {
  C: "completeness",
  X: "contradiction",
  A: "appetite",
  R: "referral",
  J: "judgment",
  K: "clearance",
};

export function ruleKind(id: RuleId): RuleKind {
  const kind = kinds[id.charAt(0)];
  if (!kind) throw new Error(`Rule ${id} has no kind`);
  return kind;
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function show(value: unknown, asMoney: boolean): string {
  if (Array.isArray(value)) {
    const names = value.map((item: unknown) =>
      typeof item === "object" && item && "name" in item ? String(item.name) : String(item),
    );
    return names.join(", ");
  }
  return typeof value === "number" && asMoney ? money.format(value) : String(value);
}

/** The rule in plain English, with the guide's own numbers filled in. */
export function explainRule(guide: Guide, id: RuleId): string {
  const { explanation, settings } = guide.rules[id];
  const values = new Map<string, unknown>(Object.entries(settings));
  return explanation.replace(/\{(\w+)(:money)?\}/g, (_match, name: string, asMoney?: string) => {
    if (!values.has(name)) throw new Error(`Rule ${id} explains "${name}", which isn't one of its settings`);
    return show(values.get(name), Boolean(asMoney));
  });
}
