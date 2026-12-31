import { formatDate, type IsoDate, yearsBefore } from "./dates";
import { openFacts } from "./facts";
import { locationName, townOf } from "./gaps";
import { factLabel, fullDollars, showValue } from "./labels";
import { type Calculated, claimsToPremium, policyYears, type PolicyYear, roofAge, valuePerSquareFoot, worstCaseLoss } from "./report-figures";
import { historyClaims, locationKey, sumOf, valueKeys } from "./rules/shared";
import type { Concern, FullView, RuleView, Statement } from "./views";

/** One of the facts a number was worked out from. */
export interface ReportInput {
  label: string;
  text: string;
  sources: string[];
}

export interface ReportRow {
  label: string;
  text: string;
  state: "known" | "missing" | "disputed";
  sources: string[];
  /** Why this row needs a look. Only a failed check, a concern or a disagreement gives it one. */
  flag: string | null;
}

/** A number, with what it was made from and how. */
export interface ReportFigure extends ReportRow {
  note: string | null;
  how: string | null;
  inputs: ReportInput[];
}

export interface ReportBuilding {
  number: number;
  name: string;
  value: number | null;
  rows: ReportRow[];
}

export interface ReportClaim {
  id: string;
  date: string | null;
  amount: string;
  open: boolean;
  text: string;
  /** Only when there's more than one location. */
  place: string | null;
  sources: string[];
}

export interface ReportCheck {
  id: string;
  title: string;
  text: string;
  sources: string[];
}

export interface Report {
  /** "Saginaw, MI", or "5 locations". */
  place: string | null;
  figures: ReportFigure[];
  business: ReportRow[];
  /** Largest value first. */
  buildings: ReportBuilding[];
  claims: {
    /** Null when there's nothing to compare, so no chart is drawn. */
    years: PolicyYear[] | null;
    list: ReportClaim[];
    none: string | null;
    pattern: Statement | null;
  };
  /** Tarnfield's own rules that this submission doesn't meet. */
  checks: ReportCheck[];
  /** Null when no agent looked for them. */
  strengths: Statement[] | null;
  concerns: Concern[];
  moreConcerns: Concern[];
  terms: ReportRow[];
  disaster: ReportRow[];
  disasterNote: Statement | null;
  worstCase: ReportFigure | null;
}

export type ReportFile = Pick<FullView, "facts" | "rules" | "recommendation" | "totalValue" | "asOf">;

export const NOT_FOUND = "Not in the papers";
const DISAGREE = "The papers disagree";
const CONCERNS_SHOWN = 4;
/** The years an underwriter looks back over. The application asks for the same. */
const CLAIM_YEARS = 5;

const SEVERITIES: Concern["severity"][] = ["high", "medium", "low"];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const bySeverity = (concerns: readonly Concern[]) => concerns.toSorted((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));

const WORTH_CHECKING = "Worth checking";

/** A smaller concern is in the list of concerns already, so its row can stay folded. Anything worse can't. */
export const mayFold = ({ flag }: ReportRow) => flag === null || flag === WORTH_CHECKING;

/** Reads one report's facts into rows. */
function rowsFrom({ facts, rules, recommendation }: ReportFile) {
  const book = openFacts(facts);
  const sourcesOf = (keys: readonly string[]) => [
    ...new Set(keys.flatMap((key) => {
      const fact = facts.find((each) => each.key === key);
      if (!fact) return [];
      return book.disputed(key) ? fact.values.flatMap(({ sources }) => sources) : (fact.accepted ?? fact.values[0])?.sources ?? [];
    })),
  ];
  const show = (key: string): string | null => {
    if (book.disputed(key)) return book.observed(key).map((value) => showValue(key, value)).join(" or ");
    const value = book.value(key);
    return value === undefined ? null : showValue(key, value);
  };

  const failed = rules.filter(({ outcome }) => outcome === "fail");
  const concerns = bySeverity(recommendation?.concerns ?? []).filter(({ severity }) => severity !== "low");
  function flagFor(keys: readonly string[]): string | null {
    if (keys.some((key) => book.disputed(key))) return DISAGREE;
    const cites = (used: readonly string[]) => used.some((key) => keys.includes(key));
    const check = failed.find(({ factsUsed }) => cites(factsUsed));
    if (check) return check.title;
    const concern = concerns.find(({ sources }) => cites(sources));
    return concern ? (concern.severity === "high" ? "Serious concern" : WORTH_CHECKING) : null;
  }

  /** `write` gets each fact as text. A part that isn't known is left out, and the row is missing when nothing is left. */
  function row(
    label: string,
    keys: readonly string[],
    write: (...parts: (string | null)[]) => string | null = (first) => first ?? null,
    /** The facts that can raise a label, when the row also uses others. */
    about = keys,
  ): ReportRow {
    const known = keys.filter((key) => show(key) !== null);
    const text = write(...keys.map(show));
    if (!text) return { label, text: NOT_FOUND, state: "missing", sources: [], flag: flagFor(about) };
    return { label, text: capital(text), state: known.some((key) => book.disputed(key)) ? "disputed" : "known", sources: sourcesOf(known), flag: flagFor(about.filter((key) => known.includes(key))) };
  }
  const inputs = (keys: readonly string[]): ReportInput[] => keys.map((key) => ({ label: factLabel(key), text: show(key) ?? NOT_FOUND, sources: sourcesOf([key]) }));
  function figure(label: string, keys: readonly string[], text: string | null, more: { note?: string | null; how?: string } = {}): ReportFigure {
    const known = text !== null;
    return {
      label,
      text: text ?? NOT_FOUND,
      state: known ? "known" : "missing",
      sources: known ? sourcesOf(keys) : [],
      flag: flagFor(keys),
      note: known ? (more.note ?? null) : null,
      how: known ? (more.how ?? null) : null,
      inputs: known ? inputs(keys) : [],
    };
  }
  return { book, show, sourcesOf, row, figure };
}
type Rows = ReturnType<typeof rowsFrom>;

const together = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(", ") || null;
const withWord = (word: string, text: string | null) => text && `${word} ${text === "Original" ? "original" : text}`;

function businessRows({ book, row }: Rows): ReportRow[] {
  /** "No", or what the application says about it. */
  const answered = (label: string, key: string) => row(label, [key, `${key}Detail`], (answer, detail) => (answer === "Yes" ? (detail ?? answer) : answer) ?? null);
  return [
    row("What it does", ["insured.operations"]),
    row("In business since", ["insured.startedYear"]),
    row("Staff", ["insured.employees"]),
    row("Annual sales", ["insured.annualSales"]),
    answered("Hazards on site", "risk.flammables"),
    answered("Safety program", "risk.safety"),
    ...(book.observed("risk.declined").includes("yes") ? [answered("Declined before", "risk.declined")] : []),
  ];
}

const years = (age: Calculated) => (age.value === 0 ? "this year" : `${age.value} ${age.value === 1 ? "year" : "years"} ago`);

function buildingOf({ book, row }: Rows, number: number, asOf: IsoDate): ReportBuilding {
  const keys = (...fields: string[]) => fields.map((field) => locationKey(number, field));
  const [age, perFoot] = [roofAge(book, number, asOf), valuePerSquareFoot(book, number)];
  return {
    number,
    name: capital(locationName(book, number)),
    value: sumOf(book, valueKeys(number)).exact ?? null,
    rows: [
      row("Construction", keys("construction", "stories"), (what, stories) => together(what, stories && `${stories} ${stories === "1" ? "story" : "stories"}`)),
      row("Built", keys("yearBuilt", "lastUpdateYear"), (built, updated) => together(built, updated && updated !== String(book.value(locationKey(number, "roofYear"))) && `last updated ${updated}`)),
      row("Roof", keys("roof", "roofYear"), (kind, year) =>
        together(kind, year && (year === "Original" ? "original to the building" : `replaced ${year}`), age !== null && (year === "Original" ? `${age.value} years old` : years(age))),
      ),
      row("Systems", keys("wiring", "plumbing", "heating"), (wiring, plumbing, heating) => together(withWord("wiring", wiring ?? null), withWord("plumbing", plumbing ?? null), withWord("heating", heating ?? null))),
      row("Used for", keys("use")),
      row("Size", keys("floorArea", ...(perFoot ? ["buildingValue"] : [])), (area) => (area ? together(`${area} sq ft`, perFoot && `insured at ${fullDollars(perFoot.value)} for each`) : null), keys("floorArea")),
      row("Sprinklers", keys("sprinklers")),
      row("Alarms", keys("alarms")),
      row("Fire service", keys("protectionClass", "hydrant", "fireStation"), (level, hydrant, station) => together(withWord("class", level ?? null), withWord("hydrant", hydrant ?? null), withWord("station", station ?? null))),
      row("Neighbors", keys("exposures")),
    ],
  };
}

function claimsOf(rows: Rows, { recommendation, asOf }: ReportFile): Report["claims"] {
  const { book, show, sourcesOf } = rows;
  const found = historyClaims(book);
  const list = (found ?? []).map(({ date, status, keys }, index) => {
    const key = (field: string) => `history.claims.${index + 1}.${field}`;
    const place = book.number(key("location"));
    return {
      id: String(index + 1),
      sort: date ?? "",
      date: date ? formatDate(date) : null,
      amount: show(keys.amount) ?? "Amount not known",
      open: status === "open",
      text: show(key("description")) ?? show(key("cause")) ?? "The papers don't say what happened.",
      place: book.locations.length > 1 && place !== undefined ? capital(locationName(book, place)) : null,
      sources: sourcesOf([keys.amount, key("description"), key("cause")]),
    };
  });
  const paid = policyYears(book, asOf);
  const compared = list.length > 0 && paid.length > 1 && paid.every(({ premium, claims }) => premium !== null && claims !== null);
  return {
    years: compared ? paid : null,
    list: list.toSorted((a, b) => b.sort.localeCompare(a.sort)).map(({ id, date, amount, open, text, place, sources }) => ({ id, date, amount, open, text, place, sources })),
    none: found === undefined ? "The claims history isn't in the papers." : found.length ? null : "No claims in the history.",
    pattern: recommendation?.claimsPattern ?? null,
  };
}

function placeOf({ book }: Rows): string | null {
  const [first, ...rest] = book.locations;
  if (first === undefined) return null;
  return rest.length ? `${rest.length + 1} locations` : together(townOf(book, first) ?? null, book.text(locationKey(first, "state")) ?? null);
}

/** Splits "about $48,000, with a lower deductible" so that the amount can stand by itself. */
function amountAndRest(text: string | null): { amount: string | null; rest: string | null } {
  const [amount, ...rest] = text?.split(/, (?=\D)/) ?? [];
  return { amount: amount ? capital(amount) : null, rest: rest.length ? capital(rest.join(", ")) : null };
}

function figuresOf({ book, show, figure }: Rows, { totalValue, asOf }: ReportFile): ReportFigure[] {
  const target = amountAndRest(show("premium.target"));
  const recent = historyClaims(book)?.filter(({ date }) => !date || date >= yearsBefore(asOf, CLAIM_YEARS));
  const amounts = recent?.map(({ keys }) => keys.amount) ?? [];
  const total = amounts.length ? sumOf(book, amounts) : undefined;
  const claimed = !recent ? null : !total ? "None" : total.exact === undefined ? `At least ${fullDollars(total.atLeast)}` : fullDollars(total.exact);
  const ratio = claimsToPremium(book, asOf);
  const running = policyYears(book, asOf).some((policy) => policy.running);
  const figures = [
    figure("Insured value", book.locations.flatMap(valueKeys), totalValue === null ? null : fullDollars(totalValue), { how: "Buildings and contents at every location, added up." }),
    figure("Target premium", ["premium.target"], target.amount, { note: target.rest }),
    figure(`Claims, ${CLAIM_YEARS} years`, amounts, claimed, { note: amounts.length ? `${amounts.length} ${amounts.length === 1 ? "claim" : "claims"}` : null, how: `Claims dated in the last ${CLAIM_YEARS} years, added up.` }),
    figure("Claims to premium", ratio?.from ?? [], ratio && `${ratio.value}%`, {
      how: `Claims in the listed policy years, divided by the premium paid for them.${running ? " The latest policy is still running, so this can change." : ""}`,
    }),
  ];
  // Two figures can come from the same claims. One label is enough.
  return figures.map((each, index) => (figures.findIndex(({ flag }) => flag === each.flag) === index ? each : { ...each, flag: null }));
}

function worstCaseOf({ book, figure }: Rows): ReportFigure | null {
  const worst = worstCaseLoss(book);
  if (!worst) return null;
  const places = worst.locations.map((location) => capital(locationName(book, location))).join(" and ");
  return figure("Worst-case loss", worst.from, fullDollars(worst.value), {
    note: book.locations.length > 1 ? `If ${places} were a total loss` : "If the building were a total loss",
    how: "Building and contents at the largest location. Business income isn't included.",
  });
}

/** Everything the report page shows, in the order it shows it. Nothing here is written by a model except the advice. */
export function reportOf(file: ReportFile): Report {
  const rows = rowsFrom(file);
  const { book, row, sourcesOf } = rows;
  const { recommendation, rules, asOf } = file;
  const concerns = bySeverity(recommendation?.concerns ?? []);
  const count = (...severities: Concern["severity"][]) => concerns.filter(({ severity }) => severities.includes(severity)).length;
  const shown = Math.max(Math.min(CONCERNS_SHOWN, count("high", "medium")), count("high"));
  const zone = row("Flood or earthquake zone", ["risk.catastrophe", "risk.catastropheDetail"], (answer, detail) =>
    answer === "No" ? "No, according to the application" : ((answer === "Yes" ? (detail ?? "Yes, according to the application") : answer) ?? null),
  );
  const wind = row("Wind and hail deductible", ["terms.windAndHail"]);
  const says = (key: string, { state, flag }: ReportRow) => recommendation?.disaster?.sources.includes(key) && state === "known" && !flag;
  const zoneSaid = recommendation?.disaster && zone.state === "known" && !zone.flag;
  return {
    place: placeOf(rows),
    figures: figuresOf(rows, file),
    business: businessRows(rows),
    buildings: book.locations.map((location) => buildingOf(rows, location, asOf)).toSorted((a, b) => (b.value ?? -1) - (a.value ?? -1)),
    claims: claimsOf(rows, file),
    checks: rules.filter(({ outcome }: RuleView) => outcome === "fail").map(({ ruleId, title, explanation, factsUsed }) => ({ id: ruleId, title, text: explanation, sources: sourcesOf(factsUsed) })),
    strengths: recommendation?.strengths ?? null,
    concerns: concerns.slice(0, shown),
    moreConcerns: concerns.slice(shown),
    terms: [row("Cover starts", ["cover.start"]), row("Deductible", ["terms.deductible"]), row("Business income", ["terms.businessIncome"])],
    disaster: [...(zoneSaid ? [] : [zone]), ...(says("terms.windAndHail", wind) ? [] : [wind])],
    disasterNote: recommendation?.disaster ?? null,
    worstCase: worstCaseOf(rows),
  };
}
