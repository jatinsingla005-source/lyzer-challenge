const LEGAL_FORMS: Record<string, string> = {
  inc: "inc",
  incorporated: "inc",
  corp: "corp",
  corporation: "corp",
  co: "co",
  company: "co",
  llc: "llc",
  ltd: "ltd",
  limited: "ltd",
  lp: "lp",
  llp: "llp",
};

export function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.'’]/g, "")
    .split(/[^\p{Letter}\p{Number}]+/u)
    .filter(Boolean);
}

function splitName(name: string) {
  const all = words(name);
  const forms: string[] = [];
  while (all.length > 1 && LEGAL_FORMS[all.at(-1)!]) forms.unshift(LEGAL_FORMS[all.pop()!]!);
  return { core: all.join(" "), form: forms.join(" ") };
}

/** The business name without punctuation, capitals or a legal ending such as "LLC". */
export const businessKey = (name: string) => splitName(name).core;

/** Leaving out "LLC", or the "LLC" of "Company LLC", isn't a contradiction. Two different endings are, because they're different companies. */
export function sameBusinessName(a: string, b: string): boolean {
  const [first, second] = [splitName(a), splitName(b)];
  const [short, long] = [first.form, second.form].sort((one, other) => one.length - other.length) as [string, string];
  return first.core === second.core && (!short || long === short || long.startsWith(`${short} `));
}

/** True when every word of a listed name appears in the other name. */
export function containsName(name: string, listed: string): boolean {
  const found = new Set(words(name));
  const wanted = businessKey(listed).split(" ").filter(Boolean);
  return wanted.length > 0 && wanted.every((word) => found.has(word));
}
