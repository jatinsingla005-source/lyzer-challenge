import { formatDate } from "./dates";
import type { FactValue } from "./facts";

const LABELS: Record<string, string> = {
  "insured.name": "Business name",
  "insured.owner": "Owner",
  "insured.operations": "What the business does",
  "insured.annualSales": "Annual sales",
  "cover.start": "Cover starts",
  "broker.answerBy": "Broker needs an answer by",
  "values.statedTotal": "Total value on the application",
  "application.claims.count": "Number of claims on the application",
  "application.claims.total": "Total of claims on the application",
  "history.valuedOn": "Claims history correct as of",
  "history.from": "Claims history starts",
  "history.claims.count": "Number of claims in the history",
  "history.claims.total": "Total of claims in the history",
};
const LOCATION_LABELS: Record<string, string> = {
  address: "Address",
  state: "State",
  construction: "Construction",
  yearBuilt: "Year built",
  lastUpdateYear: "Last major update",
  floorArea: "Floor area (sq ft)",
  use: "Use",
  sprinklers: "Sprinklers",
  buildingValue: "Building value",
  contentsValue: "Contents value",
};
const CLAIM_LABELS: Record<string, string> = { date: "Date", amount: "Amount", status: "Status", cause: "Cause", claimant: "Claimant" };

export interface FactPlace {
  group: "business" | "claims_summary" | "location" | "claim";
  number?: number;
  label: string;
}

/** Where a fact belongs on a page, and what to call it there. */
export function placeOf(key: string): FactPlace {
  const [, kind, number, field] = /^(locations|history\.claims)\.(\d+)\.(\w+)$/.exec(key) ?? [];
  if (kind === "locations") return { group: "location", number: Number(number), label: LOCATION_LABELS[field!] ?? field! };
  if (kind) return { group: "claim", number: Number(number), label: CLAIM_LABELS[field!] ?? field! };
  return { group: /claims|history/.test(key) ? "claims_summary" : "business", label: LABELS[key] ?? key };
}

/** A fact's full name, such as "Year built, location 2". */
export function factLabel(key: string): string {
  const { group, number, label } = placeOf(key);
  return number === undefined ? label : `${label}, ${group} ${number}`;
}

export const LOCATION_FIELDS = Object.keys(LOCATION_LABELS);
export const BUSINESS_KEYS = Object.keys(LABELS);

const MONEY = /(annualSales|statedTotal|claims\.total|\.amount|buildingValue|contentsValue)$/;
const YES_NO: Record<string, string> = { yes: "Yes", partial: "Partial", no: "No", open: "Open", closed: "Closed" };

/** Written out in full, so amounts can be compared. */
export const fullDollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;

export function showValue(key: string, value: FactValue): string {
  if (typeof value === "number") {
    if (MONEY.test(key)) return fullDollars(value);
    return key.endsWith(".floorArea") ? value.toLocaleString("en-US") : String(value);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
  return /\.(sprinklers|status)$/.test(key) ? (YES_NO[value] ?? value) : value;
}
