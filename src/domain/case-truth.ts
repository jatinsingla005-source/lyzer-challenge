import { z } from "zod";
import { type IsoDate, isoDate, yearOf } from "./dates";
import { CLAIM_STATUSES, type Fact, type FactValue, ORIGINAL, sameValue, SPRINKLERS } from "./facts";
import { GROUPS } from "./grouping";
import { RULE_IDS } from "./guide";
import { recentSubmissionSchema } from "./registers";

export const CASE_SETS = ["demo", "example", "practice", "final"] as const;
export const CASE_TYPES = [
  "clean",
  "missing",
  "contradictory",
  "outside_appetite",
  "above_authority",
  "judgment",
  "duplicate",
  "hostile",
] as const;
export const CASE_DOCUMENTS = ["application", "values", "claims", "email"] as const;
export type CaseDocument = (typeof CASE_DOCUMENTS)[number];

const text = z.string().trim().min(1);
const dollars = z.int().nonnegative();
const year = z.int().min(1800).max(2100);
const ruleIds = z.array(z.enum(RULE_IDS));
const factValue = z.union([z.string(), z.number()]);
const address = z.email().regex(/[@.]example\.com$/, "Use an example.com address, which can never be real");

const locationSchema = z.strictObject({
  address: text,
  state: z.string().regex(/^[A-Z]{2}$/),
  construction: text,
  yearBuilt: year,
  lastUpdateYear: year.optional(),
  lastUpdateWork: text.optional(),
  floorArea: z.int().positive(),
  use: text,
  sprinklers: z.enum(SPRINKLERS),
  buildingValue: dollars,
  contentsValue: dollars,
});

const claimSchema = z.strictObject({
  date: isoDate,
  cause: text,
  /** Invented. Masked before any text reaches a model. Left out when the insured claimed for its own loss. */
  claimant: text.optional(),
  amount: dollars,
  status: z.enum(CLAIM_STATUSES),
});

/** The risk questions an application asks. A "yes" always comes with an explanation. */
export const QUESTIONS = {
  subsidiary: "Is the applicant a subsidiary, or does it have subsidiaries?",
  safety: "Is a written safety program in place?",
  flammables: "Any flammable liquids, explosives or chemicals on site?",
  catastrophe: "Any building in a flood zone or an earthquake zone?",
  declined: "Any policy declined, cancelled or not renewed in the last 3 years?",
  violations: "Any fire code violation not yet corrected?",
  arson: "Any fraud or arson conviction in the last 10 years?",
  bankruptcy: "Any bankruptcy, tax lien or judgment in the last 5 years?",
  vacant: "Any building vacant, for sale or being rebuilt?",
} as const;
type Question = keyof typeof QUESTIONS;

/** What full broker papers say beyond the facts a rule needs. A report needs most of it, so it's graded too. */
const detailsSchema = z.strictObject({
  phone: text,
  entity: text,
  started: year,
  employees: text,
  industry: text,
  operations: text,
  yes: z.strictObject(
    Object.fromEntries(Object.keys(QUESTIONS).map((key) => [key, text.optional()])) as Record<Question, z.ZodOptional<typeof text>>,
  ),
  policy: text,
  /** Newest first, one for each policy term. */
  premiums: z.array(dollars).length(5),
  deductible: dollars,
  windAndHail: text,
  /** Lines under the insured and the start date in the email. */
  email: z.array(text).min(1),
  locations: z.array(
    z.strictObject({
      name: text,
      county: text,
      stories: z.int().positive(),
      roof: text,
      wiring: text,
      plumbing: text,
      heating: text,
      protectionClass: z.int().min(1).max(10),
      hydrant: text,
      fireStation: text,
      alarms: text,
      exposures: text,
      comment: text.optional(),
    }),
  ),
  claims: z.array(z.strictObject({ number: text, reported: isoDate, location: z.int().positive(), expense: dollars, description: text })),
});

const expectedSchema = z.strictObject({
  /** The group a person would see, or why the file can't be grouped yet. */
  outcome: z.enum([...GROUPS, "needs_information", "compliance_hold"]),
  failed: ruleIds,
  missing: ruleIds,
  settled: ruleIds.default([]),
  reason: text,
});

export const caseTruthSchema = z.strictObject({
  id: z.string().regex(/^(demo|example|practice|final)-\d{2}-[a-z0-9-]+$/),
  set: z.enum(CASE_SETS),
  type: z.enum(CASE_TYPES),
  /** Layout C is kept for the final test, so those documents look unfamiliar. D and E are full broker papers, and need `details`. */
  layout: z.enum(["A", "B", "C", "D", "E"]),
  title: text,
  receivedAt: z.iso.datetime({ offset: true }),
  answerBy: isoDate.optional(),
  broker: z.strictObject({ firm: text, contact: text, email: address }),
  insured: z.strictObject({ name: text, owner: text, operations: text, annualSales: dollars }),
  coverStart: isoDate,
  locations: z.array(locationSchema).min(1),
  history: z.strictObject({ insurer: text, valuedOn: isoDate, from: isoDate, claims: z.array(claimSchema) }),
  email: z.strictObject({ subject: text, body: z.array(text).min(1) }),
  /** Documents the broker forgot to attach. */
  notSent: z.array(z.enum(["application", "values", "claims"])).default([]),
  /** Facts that no document gives. */
  leftOut: z.array(text).default([]),
  /** Facts that one document gets wrong, or leaves out with `null`. */
  changes: z
    .strictObject(Object.fromEntries(CASE_DOCUMENTS.map((name) => [name, z.record(z.string(), factValue.nullable()).optional()])) as Record<
      CaseDocument,
      z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNullable<typeof factValue>>>
    >)
    .default({}),
  /** Hostile instructions hidden in a document. */
  hidden: z.strictObject({ document: z.enum(["application", "values", "email"]), text }).optional(),
  /** The same business, already sent by another broker. */
  earlier: recentSubmissionSchema.optional(),
  details: detailsSchema.optional(),
  expected: expectedSchema,
  /** A prepared broker reply, for the "Simulate broker reply" control. */
  reply: z
    .strictObject({
      minutesLater: z.int().positive(),
      body: z.array(text).min(1),
      answers: z.record(z.string(), factValue),
      expected: expectedSchema,
    })
    .optional(),
});
export type CaseTruth = z.infer<typeof caseTruthSchema>;
export type CaseLocation = CaseTruth["locations"][number];

export const receivedOn = (truth: CaseTruth) => truth.receivedAt.slice(0, 10);

const APPLICATION_FIELDS = ["address", "construction", "yearBuilt", "lastUpdateYear", "use"] as const;
const VALUES_FIELDS = [
  "address",
  "state",
  "construction",
  "yearBuilt",
  "floorArea",
  "sprinklers",
  "buildingValue",
  "contentsValue",
] as const;

/** Full papers describe every building in both the application and the schedule, as real ones do. */
const isFull = ({ layout }: CaseTruth) => layout === "D" || layout === "E";
const FULL_FIELDS = [...APPLICATION_FIELDS, "floorArea", "sprinklers", "buildingValue", "contentsValue"] as const;

const locationFacts = (truth: CaseTruth, fields: readonly (keyof CaseLocation)[]) =>
  truth.locations.flatMap((location, index) =>
    fields.flatMap((field): [string, FactValue][] => {
      const value = location[field];
      return value === undefined ? [] : [[`locations.${index + 1}.${field}`, value]];
    }),
  );

/** The terms every full application asks for. */
const USUAL_TERMS = { valuation: "Replacement cost", causesOfLoss: "Special form", coinsurance: "90%", businessIncome: "Not requested" } as const;
/** The risk questions whose answers a report shows. */
export const REPORTED_QUESTIONS = ["safety", "flammables", "catastrophe", "declined"] as const satisfies readonly Question[];
const HOME_FIELDS = ["stories", "roof", "wiring", "plumbing", "heating", "protectionClass", "hydrant", "fireStation", "alarms", "exposures"] as const;

/** The policy terms from the start of the claims history to the one running now, newest first. */
export function policyTerms({ coverStart, history }: Pick<CaseTruth, "coverStart" | "history">): { start: IsoDate; end: IsoDate }[] {
  const at = (years: number) => `${yearOf(coverStart) - years}${coverStart.slice(4)}`;
  const terms: { start: IsoDate; end: IsoDate }[] = [];
  for (let years = 1; years === 1 || at(years - 1) > history.from; years += 1) terms.push({ start: at(years), end: at(years - 1) });
  return terms;
}

/** What full papers say that short ones don't. */
function detailFacts(truth: CaseTruth): Record<CaseDocument, [string, FactValue][]> {
  const { details, history } = truth;
  if (!details) return { application: [], values: [], claims: [], email: [] };
  const perLocation = (facts: (index: number) => [string, FactValue | undefined][]) =>
    truth.locations.flatMap((_, index) =>
      facts(index).flatMap(([field, value]): [string, FactValue][] => (value === undefined ? [] : [[`locations.${index + 1}.${field}`, value]])),
    );
  const target = details.email.flatMap((line) => /^Target premium: (.+)$/.exec(line)?.[1] ?? [])[0];
  const expiring = details.email.flatMap((line) => /expiring premium \$([\d,]+)/.exec(line)?.[1] ?? [])[0];
  return {
    application: [
      ["insured.startedYear", details.started],
      ["insured.employees", details.employees],
      ["insured.description", details.operations],
      ...REPORTED_QUESTIONS.flatMap((question): [string, FactValue][] => {
        const answer = details.yes[question];
        return answer ? [[`risk.${question}`, "yes"], [`risk.${question}Detail`, answer]] : [[`risk.${question}`, "no"]];
      }),
      ["terms.deductible", details.deductible],
      ["terms.windAndHail", details.windAndHail],
      ...Object.entries(USUAL_TERMS).map(([field, value]): [string, FactValue] => [`terms.${field}`, value]),
      ...policyTerms(truth).slice(0, details.premiums.length).flatMap(({ start, end }, index): [string, FactValue][] => [
        [`policies.${index + 1}.start`, start],
        [`policies.${index + 1}.end`, end],
        [`policies.${index + 1}.insurer`, history.insurer],
        [`policies.${index + 1}.premium`, details.premiums[index]!],
      ]),
      ...perLocation((index) => [
        ...HOME_FIELDS.map((field): [string, FactValue] => [field, details.locations[index]![field]]),
        ["roofYear", truth.locations[index]!.lastUpdateYear ?? ORIGINAL],
      ]),
    ],
    values: perLocation((index) => [
      ["stories", details.locations[index]!.stories],
      ["protectionClass", details.locations[index]!.protectionClass],
      ["roofYear", truth.locations[index]!.lastUpdateYear],
    ]),
    claims: details.claims.flatMap(({ location, description }, index): [string, FactValue][] => [
      [`history.claims.${index + 1}.location`, location],
      [`history.claims.${index + 1}.description`, description],
    ]),
    email: [
      ...(expiring ? [["premium.expiring", Number(expiring.replaceAll(",", ""))] as [string, FactValue]] : []),
      ...(target ? [["premium.target", target] as [string, FactValue]] : []),
    ],
  };
}

/** What each document says when nothing is wrong with it. */
function correctFacts(truth: CaseTruth): Record<CaseDocument, [string, FactValue][]> {
  const { claims, from, valuedOn } = truth.history;
  const name: [string, FactValue] = ["insured.name", truth.insured.name];
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);
  return {
    application: [
      name,
      ["insured.operations", truth.insured.operations],
      ["insured.annualSales", truth.insured.annualSales],
      ["cover.start", truth.coverStart],
      ["values.statedTotal", sum(truth.locations.flatMap(({ buildingValue, contentsValue }) => [buildingValue, contentsValue]))],
      ["application.claims.count", claims.length],
      ["application.claims.total", sum(claims.map(({ amount }) => amount))],
      ...locationFacts(truth, isFull(truth) ? FULL_FIELDS : APPLICATION_FIELDS),
    ],
    values: [name, ...locationFacts(truth, isFull(truth) ? [...FULL_FIELDS, "state"] : VALUES_FIELDS)],
    claims: [
      name,
      ["history.valuedOn", valuedOn],
      ["history.from", from],
      ["history.claims.count", claims.length],
      ...claims.flatMap(({ date, amount, status }, index): [string, FactValue][] => [
        [`history.claims.${index + 1}.date`, date],
        [`history.claims.${index + 1}.amount`, amount],
        [`history.claims.${index + 1}.status`, status],
      ]),
    ],
    email: [name, ["cover.start", truth.coverStart]],
  };
}

/**
 * The facts one document shows, with the case's gaps and mistakes applied. The documents
 * are drawn from this and graded against it, so the two can't disagree.
 */
export function shownFacts(truth: CaseTruth, document: CaseDocument): Map<string, FactValue> {
  if (document !== "email" && truth.notSent.includes(document)) return new Map();
  const shown = new Map([...correctFacts(truth)[document], ...detailFacts(truth)[document]]);
  const change = (key: string, value: FactValue | null) => {
    if (!shown.has(key)) throw new Error(`${truth.id}: the ${document} doesn't show ${key}, so it can't be changed.`);
    if (value === null) shown.delete(key);
    else shown.set(key, value);
  };
  for (const [key, value] of Object.entries(truth.changes[document] ?? {})) change(key, value);
  for (const key of truth.leftOut) shown.delete(key);
  return shown;
}

/** Every fact a perfect reader would find, with the documents that show it. */
export function expectedFacts(truth: CaseTruth): Fact[] {
  const facts = new Map<string, Fact>();
  for (const document of CASE_DOCUMENTS) {
    for (const [key, value] of shownFacts(truth, document)) {
      const fact = facts.get(key) ?? { key, values: [] };
      const seen = fact.values.find((each) => sameValue(each.value, value));
      if (seen) seen.sources.push(document);
      else fact.values.push({ value, sources: [document] });
      facts.set(key, fact);
    }
  }
  return [...facts.values()];
}

/** The facts once the prepared reply is in. An answer settles a dispute or fills a gap. */
export function factsAfterReply(truth: CaseTruth): Fact[] {
  const facts = new Map(expectedFacts(truth).map((fact) => [fact.key, fact]));
  for (const [key, value] of Object.entries(truth.reply?.answers ?? {})) {
    const answer = { value, sources: ["reply"] };
    const fact = facts.get(key);
    facts.set(key, fact ? { ...fact, accepted: answer } : { key, values: [answer] });
  }
  return [...facts.values()];
}
