import guideJson from "../../../data/guide/appetite-v1.json";
import type { FactValue, Reading, RuleInput } from "@/domain/facts";
import { guideSchema } from "@/domain/guide";

export const guide = guideSchema.parse(guideJson);
export const asOf = "2026-12-29";

const passing: Record<string, FactValue> = {
  "insured.name": "Sample Works Inc.",
  "insured.business": "Commercial printing of brochures",
  "insured.owner": "Jo Sample",
  "cover.startDate": "2027-03-01",
  "sales.annual": 5_000_000,
  "values.total": 3_000_000,
  "location.1.address": "1 Sample Road, Dayton, OH 45402",
  "location.1.state": "OH",
  "location.1.buildingType": "Masonry",
  "location.1.yearBuilt": 2005,
  "location.1.floorArea": 20_000,
  "location.1.use": "Printing",
  "location.1.sprinklers": true,
  "location.1.buildingValue": 2_000_000,
  "location.1.contentsValue": 1_000_000,
  "application.claimCount": 0,
  "history.date": "2026-12-01",
  "history.from": "2021-12-01",
};

type Changes = Record<string, FactValue | null>;

/** A file that passes every rule, with the given facts changed, or removed when null. */
export function fileWith(changes: Changes = {}, rest: Partial<RuleInput> = {}): RuleInput {
  const facts = { ...passing, ...changes };
  const readings: Reading[] = Object.entries(facts).flatMap(([key, value]) =>
    value === null ? [] : [{ key, value, source: key.startsWith("history") ? "claims" : "application" }],
  );
  return {
    asOf,
    readings: [...readings, ...(rest.readings ?? [])],
    resolutions: rest.resolutions ?? [],
    broker: rest.broker === undefined ? { id: "sample", authorised: true } : rest.broker,
    otherSubmissions: rest.otherSubmissions ?? [],
    sanctionedNames: rest.sanctionedNames ?? ["Blocked Holdings"],
  };
}

export function claim(number: number, amount: number, date = "2025-06-01", status = "closed"): Changes {
  return Object.fromEntries(
    ["application", "history"].flatMap((where) => [
      [`${where}.claim.${number}.date`, date],
      [`${where}.claim.${number}.amount`, amount],
      ...(where === "history" ? [[`${where}.claim.${number}.status`, status]] : []),
    ]),
  );
}
