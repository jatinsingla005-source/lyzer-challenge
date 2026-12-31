import { maskNames } from "@/domain/views";
import type { ParsedLine } from "@/parser/types";

export interface Text {
  id: string;
  lines: ParsedLine[];
}

const LABEL = /^(claimant|claimants|claimant name|claimant's name|name of claimant|paid to|payee|injured party|third party)\s*:?$/i;
const INLINE = /\b(?:claimant(?:'s name| name)?|name of claimant|paid to|payee|injured party|third party)\s*[:\-–]\s*(.+)$/i;
const NOBODY = /^(-|–|—|n\/?a|none|nil|unknown|not known|insured|the insured|tbc|claimant \d+)$/i;
const TITLE = /^(dr|mr|mrs|ms|miss|mx|prof|rev|sir)\.?\s+/i;

const cell = (line: string) => {
  const [, sheet, column, row] = /^S(\d+)-([A-Z]+)(\d+)$/.exec(line) ?? [];
  return column ? { sheet, column, row: Number(row) } : undefined;
};

/** Finds names beside or below a claimant label. It can only find names that have such a label. */
function namesIn({ lines }: Text): string[] {
  const found: string[] = [];
  let columns: { x: number; end: number; first: boolean }[] = [];
  lines.forEach((line) => {
    const at = cell(line.line);
    if (at) {
      if (!LABEL.test(line.text)) return;
      const others = lines.flatMap((other) => {
        const place = cell(other.line);
        return place && place.sheet === at.sheet ? [{ ...place, text: other.text }] : [];
      });
      const below = others.filter(({ column, row }) => column === at.column && row > at.row);
      const beside = others.filter(({ column, row }) => row === at.row && column !== at.column);
      // Beside a label in a list, or below a heading in a table.
      const isHeading = beside.length > 1 && others.some(({ row, column }) => row === at.row + 1 && column === at.column);
      found.push(...(isHeading || beside.length === 0 ? below : beside.slice(0, 1)).map(({ text }) => text));
      return;
    }
    const inline = INLINE.exec(line.text);
    if (inline && !line.parts) found.push(inline[1]!.split(/[,;.]\s|\s\(|\s[-–]\s/)[0]!);
    const parts = line.parts ?? [];
    const labels = parts.flatMap(({ text }, position) => (LABEL.test(text) ? [position] : []));
    if (labels.length === 0) {
      for (const { x, end, first } of columns) {
        const part = parts.find((each) => Math.abs(each.x - x) < 4 || (each.x >= x - 4 && each.x < end));
        if (part && !(first && parts.length < 2)) found.push(part.text);
        else if (!line.parts && !first && line.box && Math.abs(line.box.x - x) < 4) found.push(line.text);
      }
      return;
    }
    if (parts.length === 2 && labels[0] === 0) found.push(parts[1]!.text);
    else {
      columns = labels.map((position) => ({
        x: parts[position]!.x,
        end: parts[position + 1]?.x ?? Infinity,
        first: position === 0,
      }));
    }
  });
  return found;
}

/** The ways one name may be written: "Ana Diaz", "Diaz, Ana" and "A. Diaz". */
export function spellings(name: string): string[] {
  const plain = name.replace(TITLE, "").trim();
  const words = plain.includes(",") ? plain.split(",").reverse().join(" ").trim().split(/\s+/) : plain.split(/\s+/);
  const [first, last] = [words[0]!, words.at(-1)!];
  // One word alone is often the business's name too, so only a full name is replaced everywhere.
  if (words.length < 2) return [name];
  const together = words.join(" ");
  const person = words.length <= 3 && words.every((word) => /^[\p{Lu}]/u.test(word)) && !/\b(inc|llc|co|corp|cooperative|company|ltd)\b\.?$/i.test(plain);
  return [name, plain, together, ...(person ? [`${first} ${last}`, `${last}, ${first}`, `${last} ${first}`, `${first[0]}. ${last}`, `${first[0]} ${last}`] : [])];
}

export interface Masked {
  texts: Text[];
  /** The real names, longest first, with the mask that stands in for each. */
  names: [name: string, mask: string][];
  mask: (text: string) => string;
  /** Puts the real names back into something the model returned. */
  unmask: (text: string) => string;
}

/** Replaces every claimant name with "Claimant 1" and so on, everywhere, before any model sees it. */
export function maskClaimants(texts: Text[]): Masked {
  const real: string[] = [];
  const names = new Map<string, string>();
  for (const name of texts.flatMap(namesIn).map((each) => each.trim())) {
    if (!name || NOBODY.test(name) || !/\p{L}{2}/u.test(name) || names.has(name)) continue;
    const known = spellings(name).map((each) => names.get(each)).find(Boolean);
    const mask = known ?? `Claimant ${real.push(name)}`;
    for (const each of spellings(name)) if (!names.has(each)) names.set(each, mask);
  }
  const sorted = [...names].sort(([a], [b]) => b.length - a.length);
  const mask = (text: string) => maskNames(text, sorted);
  return {
    names: sorted,
    mask,
    unmask: (text) => text.replace(/\bClaimant (\d+)\b/g, (whole, number: string) => real[Number(number) - 1] ?? whole),
    texts: texts.map(({ id, lines }) => ({
      id,
      lines: lines.map((line) => ({
        ...line,
        text: mask(line.text),
        ...(line.parts ? { parts: line.parts.map((part) => ({ ...part, text: mask(part.text) })) } : {}),
      })),
    })),
  };
}
