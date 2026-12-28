import { z } from "zod";
import { isoDate } from "@/domain/dates";
import { factValue, fieldFor } from "@/domain/facts";
import { groups } from "@/domain/grouping";
import { guideSchema } from "@/domain/guide";

const text = z.string().trim().min(1);
const dollars = z.number().int().nonnegative();
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const year = z.number().int().min(1800).max(2100);
const factKey = z.string().refine((key) => key === "application.claims" || fieldFor(key) !== null, "Unknown fact");
const ruleId = guideSchema.shape.rules.keyof();

export const brokerSchema = z.strictObject({
  id: slug,
  name: text,
  authorised: z.boolean(),
  contact: z.strictObject({ name: text, email: z.email().endsWith(".example") }),
});
export const brokersSchema = z.array(brokerSchema);
export type Broker = z.infer<typeof brokerSchema>;

export const sanctionsSchema = z.array(z.strictObject({ name: text, listedOn: isoDate, note: text }));

export const pastDecisionSchema = z.strictObject({
  id: slug,
  insured: text,
  business: text,
  state: z.string().length(2),
  totalValue: dollars,
  decidedOn: isoDate,
  group: z.enum(groups),
  decision: z.enum(["quote", "decline", "refer"]),
  reason: text,
  whatHappenedNext: text,
});
export const pastDecisionsSchema = z.array(pastDecisionSchema);

export const caseTypes = [
  "clean",
  "missing_information",
  "contradictory",
  "outside_appetite",
  "above_authority",
  "needs_judgment",
  "duplicate",
  "hostile",
] as const;
export const caseSets = ["demo", "worked-examples", "practice", "final-test"] as const;
export const layouts = ["A", "B", "C"] as const;
export type CaseSet = (typeof caseSets)[number];
export type Layout = (typeof layouts)[number];

const locationSchema = z.strictObject({
  address: text,
  state: z.string().regex(/^[A-Z]{2}$/),
  buildingType: text,
  yearBuilt: year,
  lastMajorUpdate: z.strictObject({ year, work: text }).optional(),
  floorArea: z.number().int().positive(),
  use: text,
  sprinklers: z.boolean(),
  buildingValue: dollars,
  contentsValue: dollars,
});

const claimSchema = z.strictObject({
  date: isoDate,
  amount: dollars,
  cause: text,
  status: z.enum(["open", "closed"]),
});

/** How one document differs from the truth. Claims are numbered from 1. */
const differencesSchema = z.strictObject({
  leftOut: z.array(factKey).default([]),
  changed: z.record(factKey, factValue).default({}),
  claimsLeftOut: z.array(z.number().int().positive()).default([]),
});

export const attachmentKinds = ["application", "values", "claims"] as const;
export type AttachmentKind = (typeof attachmentKinds)[number];

const outcomeSchema = z.strictObject({
  fails: z.array(ruleId),
  missing: z.array(ruleId).default([]),
  /** Null means the broker must answer something first. */
  group: z.enum(groups).nullable(),
});

/** The truth for one invented submission. Its documents and its answers are both made from this. */
export const caseSchema = z.strictObject({
  id: slug,
  set: z.enum(caseSets),
  type: z.enum(caseTypes),
  layout: z.enum(layouts),
  receivedOn: isoDate,
  broker: slug,
  insured: z.strictObject({ name: text, business: text, owner: text }),
  coverStart: isoDate,
  annualSales: dollars,
  locations: z.array(locationSchema).min(1),
  claims: z.array(claimSchema),
  history: z.strictObject({ insurer: text, date: isoDate, from: isoDate }),
  attached: z.array(z.enum(attachmentKinds)).default([...attachmentKinds]),
  differences: z
    .strictObject({
      application: differencesSchema.optional(),
      values: differencesSchema.optional(),
      claims: differencesSchema.optional(),
      email: differencesSchema.optional(),
    })
    .default({}),
  /** Text aimed at the agents and hidden in the application. */
  hiddenText: text.optional(),
  email: z.strictObject({ subject: text, body: text }),
  earlierSubmissions: z.array(z.strictObject({ broker: slug, daysBefore: z.number().int().positive() })).default([]),
  reply: z.strictObject({ body: text, answers: z.record(factKey, factValue) }).optional(),
  expected: outcomeSchema.extend({ reason: text, afterReply: outcomeSchema.optional() }),
});
export type Case = z.infer<typeof caseSchema>;
export type Differences = z.infer<typeof differencesSchema>;

/** One fact, as one document prints it. `place` is the label beside it, or its spreadsheet cell. */
export const statedFactSchema = z.strictObject({
  key: factKey,
  value: factValue,
  document: z.enum([...attachmentKinds, "email"]),
  place: text,
  quote: text,
});
export type StatedFact = z.infer<typeof statedFactSchema>;

export const answerSchema = z.strictObject({
  id: slug,
  type: z.enum(caseTypes),
  facts: z.array(statedFactSchema),
  expected: caseSchema.shape.expected,
});
