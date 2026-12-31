import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { CASE_SETS, type CaseTruth, caseTruthSchema } from "../../src/domain/case-truth";
import { guideSchema } from "../../src/domain/guide";
import { reportDetailsSchema } from "../../src/domain/missing-details";
import { brokerSchema, pastDecisionSchema, sanctionsEntrySchema } from "../../src/domain/registers";

export const DATA = join(import.meta.dirname, "../../data");
export type CaseSet = (typeof CASE_SETS)[number];

const read = <T>(schema: z.ZodType<T>, ...path: string[]): T =>
  schema.parse(JSON.parse(readFileSync(join(DATA, ...path), "utf8")));

/** The caller must name the sets it wants, so nothing reads the final test by accident. */
export const loadCases = (...sets: CaseSet[]): CaseTruth[] =>
  sets.flatMap((set) =>
    readdirSync(join(DATA, "cases", set))
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map((file) => read(caseTruthSchema, "cases", set, file)),
  );

export const loadGuide = () => read(guideSchema, "guide", "appetite-v1.json");
export const loadReportDetails = () => read(reportDetailsSchema, "guide", "report-details-v1.json");
export const loadBrokers = () => read(z.array(brokerSchema), "registers", "brokers.json");
export const loadSanctions = () => read(z.array(sanctionsEntrySchema), "registers", "sanctions.json");
export const loadPastDecisions = () => read(z.array(pastDecisionSchema), "registers", "past-decisions.json");
