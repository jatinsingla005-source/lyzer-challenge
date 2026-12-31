import { type Fact, type FactValue, type ObservedValue, sameValue } from "./facts";
import { sameBusinessName, words } from "./names";

const ABBREVIATIONS: Record<string, string> = {
  street: "st", avenue: "ave", road: "rd", drive: "dr", boulevard: "blvd", lane: "ln", court: "ct", place: "pl", highway: "hwy", parkway: "pkwy",
  north: "n", south: "s", east: "e", west: "w", suite: "ste",
};
const addressKey = (address: string) => words(address).map((word) => ABBREVIATIONS[word] ?? word).join(" ");

export const sameAddress = (a: string, b: string) => addressKey(a) === addressKey(b);

/** Whether two readings of the same fact mean the same thing, however they're written. */
export const sameReading = (key: string, a: FactValue, b: FactValue) =>
  sameValue(a, b) ||
  (key.endsWith(".address") && sameAddress(String(a), String(b))) ||
  (key === "insured.name" && sameBusinessName(String(a), String(b)));

/** Written in someone's own words, so two versions of it aren't a disagreement. The first one is kept. */
export const inOwnWords = (key: string) =>
  /^(insured\.(operations|description)|premium\.target|risk\.\w+Detail|history\.claims\.\d+\.description)$/.test(key);

export interface SavedFact {
  key: string;
  values: ObservedValue[];
  accepted: ObservedValue | null;
  status: "verified" | "missing" | "corrected";
  correctedBy: string | null;
  reason: string | null;
}

/**
 * Puts a new reading together with what people already decided. A person's choice stands until the
 * broker sends something nobody had seen when they made it. Then it's open again, with every
 * value shown, because only a person can say which is right now.
 */
export function mergeFacts(
  before: readonly SavedFact[],
  read: readonly Fact[],
  settledByPerson: (key: string, value: FactValue) => boolean,
): SavedFact[] {
  const old = new Map(before.map((fact) => [fact.key, fact]));
  const found = new Set(read.map(({ key }) => key));
  const merged = read.map((fact): SavedFact => {
    const plain: SavedFact = { ...fact, accepted: fact.accepted ?? null, status: "verified", correctedBy: null, reason: null };
    const earlier = old.get(fact.key);
    const chosen = earlier && (earlier.accepted ?? (earlier.correctedBy ? earlier.values[0]! : null));
    if (!earlier || !chosen || (!earlier.correctedBy && !settledByPerson(fact.key, chosen.value))) return plain;

    const given = [...fact.values, ...(fact.accepted ? [fact.accepted] : [])];
    const seen = [...earlier.values, chosen];
    const isNew = ({ value }: ObservedValue) => !inOwnWords(fact.key) && !seen.some((each) => sameReading(fact.key, each.value, value));
    if (!given.some(isNew)) {
      return { ...plain, accepted: chosen, status: earlier.status, correctedBy: earlier.correctedBy, reason: earlier.reason };
    }
    const all: ObservedValue[] = [];
    for (const each of [...given, chosen]) {
      if (!all.some((kept) => sameReading(fact.key, kept.value, each.value))) all.push(each);
    }
    return all.length > 1 ? { ...plain, values: all, accepted: null } : plain;
  });
  return [...merged, ...before.filter(({ key, correctedBy }) => correctedBy && !found.has(key))];
}
