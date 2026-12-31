import { CLAIM_STATUSES, type Fact, type FactValue, isDateKey, isFactKey, isNumericKey, isYesNoKey, type ObservedValue, ORIGINAL, readFactValue, sameValue, SPRINKLERS } from "@/domain/facts";
import { isMoneyKey } from "@/domain/labels";
import { inOwnWords, sameReading } from "@/domain/merging";
import type { Prepared } from "./material";
import type { ReaderOutput } from "./prompt";

export type Unit = "one" | "thousand" | "million";
const TIMES: Record<Unit, number> = { one: 1, thousand: 1_000, million: 1_000_000 };

const YEAR = /(yearBuilt|lastUpdateYear|startedYear|roofYear)$/;
/** The longest description that can be copied from several lines. */
const MOST_LINES = 8;
const OTHER_CURRENCY = /\b(CAD|EUR|GBP|AUD|MXN|CHF|JPY|INR|C\$|A\$)|[€£¥₹]|\b(euros?|pounds|pesos)\b/i;
const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SAME_WORD: Record<string, string> = {
  yes: "yes", y: "yes", full: "yes", fully: "yes", "fully sprinklered": "yes", throughout: "yes",
  partial: "partial", partly: "partial", partially: "partial", part: "partial",
  no: "no", n: "no", none: "no", "not sprinklered": "no", unsprinklered: "no",
};
const SAME_STATUS: Record<string, string> = { open: "open", pending: "open", reopened: "open", closed: "closed", settled: "closed", paid: "closed" };
const STATES: Record<string, string> = Object.fromEntries(
  "AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming,DC District of Columbia"
    .split(",")
    .map((each) => [each.slice(3).toLowerCase(), each.slice(0, 2)]),
);

const tidy = (text: string) => text.replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim();

/** Reads an amount such as "$7,200,000", "7.2m" or "USD 26,100". */
function amount(printed: string, unit: Unit): number | undefined {
  if (OTHER_CURRENCY.test(printed)) return undefined;
  const match = /^[^\d-]*?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(thousand|million|mm|[km])?\b(?![.,]?\d|\s*%)/i.exec(printed);
  if (!match) return undefined;
  const suffix = match[3]?.toLowerCase();
  const times = !suffix ? TIMES[unit] : suffix.startsWith("t") || suffix === "k" ? 1_000 : 1_000_000;
  const value = Number(match[1]!.replaceAll(",", "") + (match[2] ?? "")) * times;
  return Math.abs(value - Math.round(value)) < 0.005 ? Math.round(value) : undefined;
}

function date(printed: string): string | undefined {
  const made = (year: string, month: number, day: string) => {
    const text = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
    const real = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(text) ? text : undefined;
  };
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  let match = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(printed);
  if (match) return made(match[1]!, Number(match[2]), match[3]!);
  match = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(printed);
  if (match) return made(match[3]!, Number(match[1]), match[2]!);
  match = /\b([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/i.exec(printed);
  if (match && month(match[1]!)) return made(match[3]!, month(match[1]!), match[2]!);
  match = /\b(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?,? (\d{4})\b/i.exec(printed);
  return match && month(match[2]!) ? made(match[3]!, month(match[2]!), match[1]!) : undefined;
}

/** What a printed piece of text means for one fact, worked out in code. Undefined when it can't be. */
export function meaningOf(key: string, printed: string, unit: Unit = "one"): FactValue | undefined {
  const text = tidy(printed);
  let value: FactValue | undefined;
  if (key.endsWith(".roofYear") && sameValue(text, ORIGINAL)) value = ORIGINAL;
  else if (YEAR.test(key)) {
    const years = new Set(text.match(/\b(1[789]|20)\d{2}\b/g));
    value = years.size === 1 ? Number([...years][0]) : undefined;
  } else if (isMoneyKey(key)) value = amount(text, unit);
  else if (isNumericKey(key)) {
    const word = NUMBER_WORDS.indexOf(text.toLowerCase().split(" ")[0]!);
    value = /^(none|nil|zero)\b/i.test(text) ? 0 : word >= 0 ? word : amount(text, "one");
  } else if (isDateKey(key)) value = date(text);
  else if (key.endsWith(".sprinklers") || isYesNoKey(key)) value = SAME_WORD[text.toLowerCase()];
  else if (/^history\.claims\.\d+\.status$/.test(key)) value = SAME_STATUS[text.toLowerCase()];
  else if (key.endsWith(".state")) value = /\b[A-Z]{2}\b(?=[^A-Z]*$)/.exec(text)?.[0] ?? STATES[text.toLowerCase()];
  else value = /^(-|–|—|n\/?a|tbc|tba|unknown|not known|\?)$/i.test(text) ? undefined : text;
  if (value === undefined) return undefined;
  const checked = readFactValue(key, value);
  return "value" in checked ? checked.value : undefined;
}

/** True when the words really are on the line, and aren't part of a longer number or word. */
export function isPrinted(printed: string, line: string): boolean {
  const [wanted, text] = [tidy(printed).toLowerCase(), tidy(line).toLowerCase()];
  if (!wanted) return false;
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    const [before, after] = [text.slice(0, at), text.slice(at + wanted.length)];
    const startsInside = /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(wanted);
    const endsInside = /^[\p{L}\p{N}]/u.test(after) && /[\p{L}\p{N}]$/u.test(wanted);
    const partOfNumber = (/\d[.,]$/.test(before) && /^\d/.test(wanted)) || (/^[.,]\d/.test(after) && /\d$/.test(wanted));
    if (!startsInside && !endsInside && !partOfNumber) return true;
  }
  return false;
}

export interface Reading {
  key: string;
  value: FactValue;
  /** The line it's on, or every line of a longer description. */
  sources: string[];
}
export interface Rejected {
  key: string;
  source: string;
  why: string;
}

const statesUnit = (text: string, unit: Unit) =>
  unit === "thousand" ? /(\b|')000s?\b|thousand|\$k\b|\(k\)/i.test(text) : /million|\$mm?\b|\bmm\b/i.test(text);

const LISTED = new Set<string>([...SPRINKLERS, ...CLAIM_STATUSES]);

/** Checks everything the Reader returned against the lines it cited. Only what survives is a fact. */
export function verify(output: ReaderOutput, { lines, masked }: Prepared): { readings: Reading[]; rejected: Rejected[] } {
  const readings: Reading[] = [];
  const rejected: Rejected[] = [];
  const keep = (key: string, value: FactValue, sources: string[]) =>
    readings.push({ key, value: typeof value === "string" ? masked.unmask(value) : value, sources });
  const order = [...lines.keys()];
  /** The cited lines, or why they can't be used together. */
  const linesFrom = (key: string, source: string, through: string | null): { sources: string[]; text: string } | { why: string } => {
    const last = through ?? source;
    for (const each of [source, last]) if (!lines.has(each)) return { why: `There is no line ${each}.` };
    if (last !== source && !inOwnWords(key)) return { why: `${key} has to be on one line.` };
    const sources = order.slice(order.indexOf(source), order.indexOf(last) + 1);
    const documentOf = (each: string) => each.split("-")[0];
    if (!sources.length || documentOf(source) !== documentOf(last)) return { why: `${source} to ${last} isn't one passage.` };
    if (sources.length > MOST_LINES) return { why: `${source} to ${last} is more than ${MOST_LINES} lines.` };
    return { sources, text: sources.map((each) => lines.get(each)!.text).join(" ") };
  };
  const unitProblem = (unit: Unit, source: string | null) => {
    if (unit === "one") return undefined;
    const line = source ? lines.get(source) : undefined;
    return line && statesUnit(line.text, unit) ? undefined : `No line was cited that says amounts are in ${unit}s.`;
  };

  for (const { key, printed, value, source, through, unit, unitSource } of output.readings) {
    const reject = (why: string) => rejected.push({ key, source, why });
    const cited = linesFrom(key, source, through);
    const badUnit = isMoneyKey(key) ? unitProblem(unit, unitSource) : undefined;
    if (!isFactKey(key)) reject("This isn't one of the facts to find.");
    else if ("why" in cited) reject(cited.why);
    else if (!isPrinted(printed, cited.text)) reject(`"${printed}" isn't printed on ${source}.`);
    else if (badUnit) reject(badUnit);
    else {
      let meaning = meaningOf(key, printed, unit);
      // A word we don't know, such as "Wet system". The Reader's meaning stands if it's an allowed one.
      if (meaning === undefined && LISTED.has(value) && /\.(sprinklers|status)$/.test(key)) meaning = value;
      const claimed = typeof meaning === "number" ? Number(value.replace(/[$,\s]/g, "")) : value.trim();
      const free = typeof meaning === "string" && !isDateKey(key) && !isYesNoKey(key) && !/\.(sprinklers|status|state)$/.test(key);
      if (meaning === undefined) reject(`"${printed}" can't be read as a value for ${key}.`);
      else if (!free && !sameValue(meaning, claimed)) reject(`"${printed}" means ${meaning}, not ${value}.`);
      else keep(key, meaning, cited.sources);
    }
  }

  for (const { sheet, layout, fields, locations, unit, unitSource } of output.tables) {
    const badUnit = unitProblem(unit, unitSource);
    const [columnPart, rowPart] = [/^[A-Z]{1,3}$/, /^\d+$/];
    for (const { field, at } of fields) {
      if (!isFactKey(`locations.1.${field}`)) {
        rejected.push({ key: field, source: sheet, why: "This isn't one of the facts to find." });
        continue;
      }
      if (badUnit && isMoneyKey(`.${field}`)) {
        rejected.push({ key: field, source: sheet, why: badUnit });
        continue;
      }
      for (const { number, at: place } of locations) {
        const [column, row] = layout === "rows" ? [at, place] : [place, at];
        const key = `locations.${number}.${field}`;
        if (!columnPart.test(column) || !rowPart.test(row) || number < 1 || !isFactKey(key)) {
          rejected.push({ key, source: `${sheet}-${column}${row}`, why: "This isn't a cell." });
          continue;
        }
        const source = `${sheet}-${column}${row}`;
        const line = lines.get(source);
        const value = line && meaningOf(key, line.text, unit);
        // An empty cell is simply missing. The rules will ask for it.
        if (value !== undefined) keep(key, value, [source]);
        else if (line && !/^\W*$/.test(line.text)) rejected.push({ key, source, why: `"${line.text}" can't be read as a value for ${key}.` });
      }
    }
  }
  return { readings, rejected };
}


const CLAIM_TEXT = /^(history\.claims\.\d+)\.(cause|description)$/;

/**
 * Short papers only name a claim's cause, and the Reader may give those words twice, or cut one short.
 * The fuller one is the cause. Anything of more than one sentence is a real description, and stays.
 */
export function withoutRepeatedCauses(readings: readonly Reading[]): Reading[] {
  const claimOf = ({ key }: Reading) => CLAIM_TEXT.exec(key)?.[1];
  const text = ({ value }: Reading) => String(value).toLowerCase();
  const isLong = (reading: Reading) => /[.!?]\s+\S/.test(text(reading));
  const isRepeat = (one: Reading, other: Reading) =>
    !isLong(one) && !isLong(other) && one.key !== other.key && claimOf(one) !== undefined && claimOf(one) === claimOf(other) && one.sources.join() === other.sources.join() && (text(one).includes(text(other)) || text(other).includes(text(one)));
  return readings.flatMap((reading) => {
    const repeat = readings.find((other) => isRepeat(reading, other));
    if (!repeat) return [reading];
    if (reading.key.endsWith(".description")) return [];
    return [text(repeat).length > text(reading).length ? { ...reading, value: repeat.value } : reading];
  });
}

const RENEWED = /^locations\.(\d+)\.(roofYear|wiring|plumbing|heating)$/;

/**
 * Replacing the roof, wiring, plumbing or heating is a major update, so the newest one gives the year
 * when the papers don't state it. If papers disagree about the roof, they disagree about this too.
 */
export function withLastUpdates(readings: readonly Reading[]): Reading[] {
  const renewed = readings.flatMap(({ key, value, sources }) => {
    const [, location, part] = RENEWED.exec(key) ?? [];
    const year = Number(value);
    return location && year >= 1700 && year < 2100 ? [{ key: `locations.${location}.lastUpdateYear`, value: year, sources, part }] : [];
  });
  const stated = new Set(readings.map(({ key }) => key));
  const worked = [...Map.groupBy(renewed.filter(({ key }) => !stated.has(key)), ({ key }) => key).values()].flatMap((years) => {
    const roofs = years.filter(({ part }) => part === "roofYear");
    if (new Set(roofs.map(({ value }) => value)).size > 1) return roofs;
    const newest = Math.max(...years.map(({ value }) => value));
    return years.filter(({ value }) => value === newest);
  });
  return [...readings, ...worked.map(({ key, value, sources }) => ({ key, value, sources }))];
}

export interface Answer extends ObservedValue {
  key: string;
}

/**
 * Groups readings into facts. Two different values are a contradiction, and stay one until the
 * broker's answer or a person settles it.
 */
export function toFacts(readings: readonly Reading[], answers: ReadonlySet<string>): { facts: Fact[]; settled: Answer[] } {
  const isAnswer = ({ sources }: Reading) => answers.has(sources[0]!.split("-")[0]!);
  const facts = new Map<string, Fact>();
  const add = (values: ObservedValue[], { key, value, sources }: Reading) => {
    const seen = values.find((each) => sameReading(key, each.value, value));
    if (!seen && values.length && inOwnWords(key)) return;
    if (!seen) values.push({ value, sources: [...sources] });
    else seen.sources.push(...sources.filter((source) => !seen.sources.includes(source)));
  };
  for (const reading of readings.filter((each) => !isAnswer(each))) {
    const fact = facts.get(reading.key) ?? { key: reading.key, values: [] };
    add(fact.values, reading);
    facts.set(reading.key, fact);
  }
  const settled: Answer[] = [];
  for (const [key, given] of Map.groupBy(readings.filter(isAnswer), ({ key: each }) => each)) {
    const values: ObservedValue[] = [];
    for (const reading of given) add(values, reading);
    const fact = facts.get(key);
    // The newest answer wins, because a broker may correct an earlier one.
    const latest = values.at(-1)!;
    if (!fact) facts.set(key, { key, values: [latest] });
    else if (fact.values.length === 1 && sameReading(key, fact.values[0]!.value, latest.value)) fact.values[0]!.sources.push(...latest.sources);
    else facts.set(key, { ...fact, accepted: latest });
    if (!fact || facts.get(key)!.accepted) settled.push({ key, ...latest });
  }
  return { facts: [...facts.values()].sort((a, b) => a.key.localeCompare(b.key)), settled };
}
