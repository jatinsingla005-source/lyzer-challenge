import { formatDate } from "./dates";
import { type FactValue, isYesNoKey } from "./facts";

const LABELS: Record<string, string> = {
  "insured.name": "Business name",
  "insured.owner": "Owner",
  "insured.operations": "What the business does",
  "insured.description": "Description",
  "insured.startedYear": "In business since",
  "insured.employees": "Staff",
  "insured.annualSales": "Annual sales",
  "risk.safety": "Written safety program",
  "risk.safetyDetail": "About the safety program",
  "risk.flammables": "Flammables or chemicals on site",
  "risk.flammablesDetail": "About the flammables or chemicals",
  "risk.catastrophe": "Flood or earthquake zone",
  "risk.catastropheDetail": "About the flood or earthquake zone",
  "risk.declined": "Cover declined or not renewed",
  "risk.declinedDetail": "About the declined cover",
  "cover.start": "Cover starts",
  "broker.answerBy": "Broker needs an answer by",
  "values.statedTotal": "Total value on the application",
  "application.claims.count": "Number of claims on the application",
  "application.claims.total": "Total of claims on the application",
  "history.valuedOn": "Claims history correct as of",
  "history.from": "Claims history starts",
  "history.claims.count": "Number of claims in the history",
  "history.claims.total": "Total of claims in the history",
  "premium.target": "Target premium",
  "premium.expiring": "Premium paid now",
  "terms.deductible": "Deductible",
  "terms.windAndHail": "Wind and hail deductible",
  "terms.valuation": "Valuation",
  "terms.causesOfLoss": "Causes of loss",
  "terms.coinsurance": "Coinsurance",
  "terms.businessIncome": "Business income",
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
  stories: "Stories",
  roof: "Roof",
  roofYear: "Roof replaced",
  wiring: "Wiring",
  plumbing: "Plumbing",
  heating: "Heating",
  protectionClass: "Fire protection class",
  hydrant: "Hydrant",
  fireStation: "Fire station",
  alarms: "Alarms",
  exposures: "Neighbors",
};
const CLAIM_LABELS: Record<string, string> = { date: "Date", amount: "Amount", status: "Status", cause: "Cause", location: "Location", description: "What happened", claimant: "Claimant" };
const POLICY_LABELS: Record<string, string> = { start: "Starts", end: "Ends", insurer: "Insurer", premium: "Premium" };

export interface FactPlace {
  group: "business" | "location" | "terms" | "policy" | "claims_summary" | "claim";
  number?: number;
  label: string;
}

/** Where a fact belongs on a page, and what to call it there. */
export function placeOf(key: string): FactPlace {
  const [, kind, number, field] = /^(locations|policies|history\.claims)\.(\d+)\.(\w+)$/.exec(key) ?? [];
  if (kind === "locations") return { group: "location", number: Number(number), label: LOCATION_LABELS[field!] ?? field! };
  if (kind === "policies") return { group: "policy", number: Number(number), label: POLICY_LABELS[field!] ?? field! };
  if (kind) return { group: "claim", number: Number(number), label: CLAIM_LABELS[field!] ?? field! };
  const group = /^(terms|premium)\./.test(key) ? "terms" : /claims|history/.test(key) ? "claims_summary" : "business";
  return { group, label: LABELS[key] ?? key };
}

/** A fact's full name, such as "Year built, location 2". */
export function factLabel(key: string): string {
  const { group, number, label } = placeOf(key);
  return number === undefined ? label : `${label}, ${group} ${number}`;
}

export const LOCATION_FIELDS = Object.keys(LOCATION_LABELS);
export const POLICY_FIELDS = Object.keys(POLICY_LABELS);
export const CLAIM_FIELDS = Object.keys(CLAIM_LABELS);
export const BUSINESS_KEYS = Object.keys(LABELS);

const MONEY = /(annualSales|statedTotal|claims\.total|\.amount|buildingValue|contentsValue|terms\.deductible|premium\.expiring|\.premium)$/;
/** Every fact that is an amount in dollars. */
export const isMoneyKey = (key: string) => MONEY.test(key);
const YES_NO: Record<string, string> = { yes: "Yes", partial: "Partial", no: "No", open: "Open", closed: "Closed" };

/** Written out in full, so amounts can be compared. */
export const fullDollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;

export function showValue(key: string, value: FactValue): string {
  if (typeof value === "number") {
    if (MONEY.test(key)) return fullDollars(value);
    return key.endsWith(".floorArea") ? value.toLocaleString("en-US") : String(value);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
  return /\.(sprinklers|status)$/.test(key) || isYesNoKey(key) ? (YES_NO[value] ?? value) : value;
}
