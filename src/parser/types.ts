export type FileKind = "pdf" | "xlsx" | "txt";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const KINDS: readonly FileKind[] = ["pdf", "xlsx", "txt"];
export const kindFromName = (name: string): FileKind | undefined => KINDS.find((kind) => name.toLowerCase().endsWith(`.${kind}`));

/** Position on the page in points, measured from the top left. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Part {
  text: string;
  x: number;
  width: number;
}

export interface ParsedLine {
  /** Such as "P1-L14", or "S1-B7" for a cell. */
  line: string;
  text: string;
  page?: number;
  sheet?: string;
  box?: Box;
  /** The separate pieces of a printed line, left to right. They show where a table's columns are. */
  parts?: Part[];
}

export const PROBLEMS = ["password", "corrupt", "scan", "unsupported", "disguised", "empty", "too_big", "too_long", "too_slow"] as const;
export type FileProblem = (typeof PROBLEMS)[number];

export type Parsed =
  | { ok: true; kind: FileKind; lines: ParsedLine[]; notes: string[] }
  | { ok: false; problem: FileProblem; found?: string };

/** What the assistant reads. The file's name comes first, so it's always clear which one is meant. */
export function problemText(name: string, problem: FileProblem, found?: string): string {
  switch (problem) {
    case "password":
      return `${name} is protected with a password, so it can't be opened.`;
    case "corrupt":
      return `${name} is damaged and can't be opened.`;
    case "scan":
      return `${name} is a scan or a photo, with no text to read.`;
    case "unsupported":
      return `${name} is ${found ?? "a type of file we can't read"}. Only PDF, XLSX and TXT files can be read.`;
    case "disguised":
      return `${name} isn't really ${name.toLowerCase().endsWith(".xlsx") ? "an XLSX" : `a ${name.split(".").pop()!.toUpperCase()}`} file. It looks like ${found ?? "something else"}.`;
    case "empty":
      return `${name} is empty.`;
    case "too_big":
      return `${name} is larger than 10 MB.`;
    case "too_long":
      return `${name} is too long to read automatically.`;
    case "too_slow":
      return `${name} took too long to open, so we stopped.`;
  }
}
