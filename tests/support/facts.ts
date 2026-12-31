import type { Fact, FactValue } from "@/domain/facts";
import { guideSchema } from "@/domain/guide";
import type { RuleContext } from "@/domain/rules";
import guide from "../../data/guide/appetite-v1.json";

type Changes = Record<string, FactValue | readonly FactValue[] | null>;

const location = {
  address: "18 Alder Way, Dayton",
  state: "OH",
  construction: "Masonry",
  yearBuilt: 2010,
  floorArea: 20_000,
  use: "Warehouse",
  sprinklers: "yes",
  buildingValue: 3_000_000,
  contentsValue: 1_000_000,
};

const clean: Changes = {
  "insured.name": "Fernhill Paper LLC",
  "insured.operations": "Paper goods wholesaler",
  "insured.annualSales": 9_000_000,
  "cover.start": "2027-02-01",
  "values.statedTotal": 8_000_000,
  "application.claims.count": 1,
  "application.claims.total": 20_000,
  "history.valuedOn": "2026-12-01",
  "history.from": "2021-12-01",
  "history.claims.count": 1,
  "history.claims.1.date": "2024-03-04",
  "history.claims.1.amount": 20_000,
  "history.claims.1.status": "closed",
  ...Object.fromEntries([1, 2].flatMap((n) => Object.entries(location).map(([key, value]) => [`locations.${n}.${key}`, value]))),
};

/** A clean submission with some facts changed. `null` removes a fact, and a list makes the documents disagree. */
export function factsWith(changes: Changes = {}): Fact[] {
  return Object.entries({ ...clean, ...changes }).flatMap(([key, value]) =>
    value === null
      ? []
      : { key, values: [value].flat().map((each, index) => ({ value: each as FactValue, sources: [`document ${index + 1}`] })) },
  );
}

/** Records the answer that settles a disagreement. */
export const settle = (facts: Fact[], key: string, value: FactValue): Fact[] =>
  facts.map((fact) => (fact.key === key ? { ...fact, accepted: { value, sources: ["reply"] } } : fact));

export const context: RuleContext = {
  guide: guideSchema.parse(guide),
  asOf: "2026-12-29",
  brokerFirm: "Test Brokers",
  registers: {
    brokers: [
      { firm: "Test Brokers", authorised: true, contact: "Ana", email: "ana@example.com" },
      { firm: "Lapsed Brokers", authorised: false, contact: "Ben", email: "ben@example.com" },
    ],
    sanctions: [{ name: "Vostrane Trading", aliases: ["Vostrane Metals Group"] }],
    recentSubmissions: [
      {
        reference: "TCI-0900",
        insuredName: "Quarry Lane Foods Inc",
        addresses: ["4 Quarry Lane, Lima"],
        brokerFirm: "Other Brokers",
        receivedOn: "2026-12-17",
      },
    ],
  },
};
