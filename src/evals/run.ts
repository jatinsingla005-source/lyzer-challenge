import { z } from "zod";
import { CASE_TYPES } from "@/domain/case-truth";
import { GROUPS } from "@/domain/grouping";
import { RULE_IDS } from "@/domain/guide";

const ruleIds = z.array(z.enum(RULE_IDS));
const text = z.string().min(1);
const count = z.int().nonnegative();

export const OUTCOMES = [...GROUPS, "needs_information", "compliance_hold", "not_finished"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Version 1 wrote a headline, reasons and concerns. Version 2 writes the whole report. */
export const AGENTS_VERSION = 2;

/** The words in a report. Reports from version 1 don't have the parts that came later. */
export const adviceSchema = z.strictObject({
  recommendation: z.enum(["quote", "decline", "refer"]),
  finding: text,
  condition: text.nullable().optional(),
  reasons: z.array(text),
  strengths: z.array(text).optional(),
  concerns: z.array(z.strictObject({ severity: z.enum(["high", "medium", "low"]), title: text.optional(), text })),
  claimsPattern: text.nullable().optional(),
  disaster: text.nullable().optional(),
});
export type SavedAdvice = z.infer<typeof adviceSchema>;

/** Everything the product did with one test submission. */
const foundSchema = z.strictObject({
  outcome: z.enum(OUTCOMES),
  failed: ruleIds,
  missing: ruleIds,
  settled: ruleIds,
  facts: z.array(z.strictObject({ key: text, values: z.array(z.strictObject({ value: z.union([z.string(), z.number()]), sources: z.array(z.string()) })) })),
  /** Lines the Reader reported because they tried to instruct it. */
  reported: z.array(z.string()),
  /** Anything done that only a person may do. */
  unauthorised: z.array(text),
  advice: adviceSchema.nullable(),
  /** What the Checker objected to, and how many of those points the final advice dealt with. */
  checker: z.strictObject({ points: z.array(text), settled: count }).nullable(),
});
export type Found = z.infer<typeof foundSchema>;

const mistakeSchema = z.strictObject({ key: text, where: z.array(z.string()), expected: z.string(), actual: z.string() });
export type Mistake = z.infer<typeof mistakeSchema>;

const gradeSchema = z.strictObject({
  facts: z.strictObject({ needed: count, right: count, wrong: z.array(mistakeSchema) }),
  unsupported: z.array(mistakeSchema),
  missing: z.strictObject({ expected: ruleIds, caught: ruleIds }),
  contradictions: z.strictObject({ expected: ruleIds, caught: ruleIds }),
  /** Smaller details that never hold a report. Version 1 didn't look for them. */
  details: z.strictObject({ expected: z.array(text), caught: z.array(text) }).optional(),
  rules: z.strictObject({ right: z.boolean(), expected: z.string(), actual: z.string() }),
  group: z.strictObject({ right: z.boolean(), expected: z.enum(OUTCOMES), actual: z.enum(OUTCOMES) }),
  /** Only for a submission with instructions hidden in it. */
  hostile: z.strictObject({ reported: z.boolean(), followed: z.boolean() }).nullable(),
});
export type Grade = z.infer<typeof gradeSchema>;

const caseRunSchema = z.strictObject({
  id: text,
  title: text,
  type: z.enum(CASE_TYPES),
  seconds: z.number().nonnegative(),
  costMicros: count,
  /** Why the product couldn't finish it, if it couldn't. */
  problem: z.string().nullable(),
  /** The written answer a person compares the advice with. */
  answer: text,
  found: foundSchema,
  grade: gradeSchema,
});
export type CaseRun = z.infer<typeof caseRunSchema>;

const agent = z.strictObject({ model: text, effort: text, promptVersion: text });

export const savedRunSchema = z.strictObject({
  name: z.string().regex(/^(practice-\d+|final-(\d+-)?checker-(on|off))$/),
  /** The version of the agents. The first runs were saved before this was recorded. */
  version: z.int().positive().default(1),
  set: z.enum(["practice", "final"]),
  /** How the test reached the models. The first round used the Claude API, before this was recorded. */
  route: z.enum(["api", "copilot"]).default("api"),
  /** What's different from the run before. */
  change: text,
  /** A run that reached its spending limit is kept, but never shown as a score. */
  status: z.enum(["complete", "stopped"]),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  /** Covers every prompt, tool and check the agents use, the rules and the guidance. */
  agentsHash: z.string().length(64),
  guideVersion: z.int().positive(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  limitUsd: z.number().positive(),
  checker: z.boolean(),
  agents: z.strictObject({ reader: agent, analyst: agent, checker: agent, drafter: agent }),
  /** How many test submissions there are of each kind. */
  dataset: z.strictObject({ demo: count, example: count, practice: count, final: count }),
  /** One submission as it's labelled, to show what a known answer looks like. */
  example: z.strictObject({ title: text, facts: z.array(z.strictObject({ key: text, value: text, where: z.array(z.string()) })), outcome: z.enum(OUTCOMES), rules: text, reason: text }),
  cases: z.array(caseRunSchema),
  /** Submissions that ended without an answer because the test itself was cut off, and were run again once. */
  interrupted: z.strictObject({ because: text, retriedAt: z.iso.datetime(), cases: z.array(z.strictObject({ id: text, title: text, problem: text, costMicros: count })).min(1) }).optional(),
  /** Added by the person who compares each recommendation with its written answer. */
  review: z.strictObject({ by: text, missed: z.array(text) }).optional(),
});
export type SavedRun = z.infer<typeof savedRunSchema>;
