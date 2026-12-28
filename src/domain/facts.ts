import { z } from "zod";
import { isoDate } from "./dates";

const text = z.string().trim().min(1);
const money = z.number().nonnegative();
const wholeNumber = z.number().int().nonnegative();
const year = z.number().int().min(1600).max(2200);

type FieldKind = "text" | "date" | "money" | "number" | "year" | "yes_no" | "state";
type Field = { label: string; kind: FieldKind; schema: z.ZodType<FactValue> };

export type FactValue = string | number | boolean;
export const factValue = z.union([z.string(), z.number(), z.boolean()]);

const field = (label: string, kind: FieldKind, schema: z.ZodType<FactValue>): Field => ({ label, kind, schema });

/** Facts that appear once in a submission. */
export const generalFields = {
  "insured.name": field("Legal name", "text", text),
  "insured.business": field("Business", "text", text),
  "insured.owner": field("Owner", "text", text),
  "cover.startDate": field("Cover start date", "date", isoDate),
  "sales.annual": field("Annual sales", "money", money),
  "values.total": field("Stated total insured value", "money", money),
  "application.claimCount": field("Number of claims on the application", "number", wholeNumber),
  "history.date": field("Claims history dated", "date", isoDate),
  "history.from": field("Claims history covers from", "date", isoDate),
} as const;

/** Facts repeated for each location, as `location.<number>.<field>`. */
export const locationFields = {
  address: field("Address", "text", text),
  state: field("State", "state", text),
  buildingType: field("Building type", "text", text),
  yearBuilt: field("Year built", "year", year),
  floorArea: field("Floor area", "number", z.number().positive()),
  use: field("Use", "text", text),
  sprinklers: field("Sprinklers", "yes_no", z.boolean()),
  buildingValue: field("Building value", "money", money),
  contentsValue: field("Contents value", "money", money),
  lastMajorUpdate: field("Last major update", "year", year),
} as const;

/** Facts repeated for each claim, as `application.claim.<n>.<field>` or `history.claim.<n>.<field>`. */
export const claimFields = {
  date: field("Date of loss", "date", isoDate),
  amount: field("Amount", "money", money),
  cause: field("Cause", "text", text),
  status: field("Status", "text", z.enum(["open", "closed"])),
} as const;

export type LocationField = keyof typeof locationFields;
export type ClaimField = keyof typeof claimFields;
type ClaimSource = "application" | "history";

const has = <T extends object>(object: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(object, key);

/** What a fact key means, or null when it isn't one we know. */
export function fieldFor(key: string): Field | null {
  if (has(generalFields, key)) return generalFields[key];
  const location = /^location\.[1-9]\d*\.(\w+)$/.exec(key)?.[1];
  if (location && has(locationFields, location)) return locationFields[location];
  const claim = /^(?:application|history)\.claim\.[1-9]\d*\.(\w+)$/.exec(key)?.[1];
  if (claim && has(claimFields, claim)) return claimFields[claim];
  return null;
}

export const readingSchema = z
  .object({ key: z.string(), value: factValue, source: z.string().min(1) })
  .refine(({ key, value }) => fieldFor(key)?.schema.safeParse(value).success === true, {
    message: "Unknown fact, or a value of the wrong kind",
  });

/** One value, as one document states it. A fact can have several readings. */
export type Reading = z.infer<typeof readingSchema>;

/**
 * A contradiction someone has settled. The key is a fact, or `application.claims`
 * when the broker confirms that the claims history is right.
 */
export type Resolution = { key: string; value: FactValue };

export type EarlierSubmission = { insuredName: string; brokerId: string; receivedOn: string };

export type RuleInput = {
  /** The date the file is judged on. */
  asOf: string;
  readings: readonly Reading[];
  resolutions: readonly Resolution[];
  /** Null when the sender isn't on the register. */
  broker: { id: string; authorised: boolean } | null;
  otherSubmissions: readonly EarlierSubmission[];
  sanctionedNames: readonly string[];
};

export type Claim = { number: number; date?: string; amount?: number; status?: string };

/** Ignores case and punctuation, so "Works, Inc." and "WORKS INC" are the same name. */
export const plainName = (name: string) =>
  name
    .toLowerCase()
    .replaceAll("&", " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const legalEndings = new Set(["inc", "incorporated", "llc", "ltd", "limited", "co", "company", "corp", "corporation"]);

/** The name without "Inc", "LLC" and similar, for comparing one business with another. */
export function businessName(name: string): string {
  const words = plainName(name).split(" ");
  while (words.length > 1 && legalEndings.has(words.at(-1) ?? "")) words.pop();
  return words.join(" ");
}

/** Reads the facts for one rule, and remembers which ones it used. */
export class FactReader {
  readonly used: string[] = [];
  private readonly byKey = new Map<string, FactValue[]>();
  private readonly settledKeys: Set<string>;

  constructor(private readonly input: Pick<RuleInput, "readings" | "resolutions">) {
    for (const { key, value } of input.readings) {
      const values = this.byKey.get(key) ?? [];
      this.byKey.set(key, [...values, value]);
    }
    this.settledKeys = new Set(input.resolutions.map(({ key }) => key));
    for (const { key, value } of input.resolutions) this.byKey.set(key, [value]);
  }

  private note(key: string) {
    if (!this.used.includes(key)) this.used.push(key);
  }

  private read(key: string): FactValue | undefined {
    this.note(key);
    return this.isContested(key) ? undefined : this.byKey.get(key)?.[0];
  }

  /** Every value stated for a fact, whether or not they agree. */
  every(key: string): FactValue[] {
    if (this.byKey.has(key)) this.note(key);
    return this.byKey.get(key) ?? [];
  }

  /** Free text is worded differently in each document, so only names, numbers, dates, states and yes/no are compared. */
  isContested(key: string): boolean {
    const field = fieldFor(key);
    if (!field || (field.kind === "text" && key !== "insured.name")) return false;
    const values = this.byKey.get(key) ?? [];
    const different = new Set(values.map((value) => (typeof value === "string" ? plainName(value) : value)));
    return different.size > 1;
  }

  wasSettled = (key: string) => this.settledKeys.has(key);
  has = (key: string) => this.byKey.has(key);
  text(key: string): string | undefined {
    const value = this.read(key);
    return typeof value === "string" ? value : undefined;
  }
  number(key: string): number | undefined {
    const value = this.read(key);
    return typeof value === "number" ? value : undefined;
  }
  yesNo(key: string): boolean | undefined {
    const value = this.read(key);
    return typeof value === "boolean" ? value : undefined;
  }

  keys = () => [...this.byKey.keys()];

  private numbersOf(pattern: RegExp): number[] {
    const found = this.keys().flatMap((key) => {
      const number = pattern.exec(key)?.[1];
      return number ? [Number(number)] : [];
    });
    return [...new Set(found)].sort((a, b) => a - b);
  }

  locations = () => this.numbersOf(/^location\.(\d+)\./);

  claims(source: ClaimSource): Claim[] {
    return this.numbersOf(new RegExp(`^${source}\\.claim\\.(\\d+)\\.`)).map((number) => {
      const key = (field: ClaimField) => `${source}.claim.${number}.${field}`;
      return {
        number,
        date: this.text(key("date")),
        amount: this.number(key("amount")),
        ...(source === "history" ? { status: this.text(key("status")) } : {}),
      };
    });
  }
}
