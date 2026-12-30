/**
 * Runs alone in its own process, with no environment, no network and no files except the
 * libraries below. A broker's file comes in through stdin and lines go out through stdout.
 * Start it only through `parseFile`, which sets those limits.
 */
import type { FileKind, Parsed, ParsedLine, Part } from "./types";

const MAX_PAGES = 200;
const MAX_LINES = 20_000;
const MAX_UNZIPPED = 100 * 1024 * 1024;

class Unreadable extends Error {
  readonly result: Extract<Parsed, { ok: false }>;
  // Node runs this file as it is, and can't expand the shorter form.
  constructor(result: Extract<Parsed, { ok: false }>) {
    super(result.problem);
    this.result = result;
  }
}
const stop = (problem: Extract<Parsed, { ok: false }>["problem"], found?: string): never => {
  throw new Unreadable({ ok: false, problem, ...(found ? { found } : {}) });
};

const startsWith = (bytes: Uint8Array, ...magic: number[]) => magic.every((byte, index) => bytes[index] === byte);
const NAMES: Record<FileKind, string> = { pdf: "a PDF", xlsx: "a spreadsheet", txt: "plain text" };

/** What the file really is, from its contents. The name proves nothing. */
async function kindOf(bytes: Uint8Array): Promise<FileKind> {
  if (bytes.length === 0) stop("empty");
  const text = Buffer.from(bytes);
  if (text.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (startsWith(bytes, 0x50, 0x4b)) {
    const names = new Set<string>();
    let size = 0;
    const { unzipSync } = await import("fflate");
    try {
      unzipSync(bytes, {
        filter: ({ name, originalSize }) => {
          names.add(name);
          size += originalSize;
          return false;
        },
      });
    } catch {
      stop("corrupt");
    }
    if (size > MAX_UNZIPPED) stop("too_long");
    if (names.has("xl/workbook.xml")) return "xlsx";
    if (names.has("word/document.xml")) stop("unsupported", "a Word document");
    if (names.has("ppt/presentation.xml")) stop("unsupported", "a PowerPoint file");
    stop("unsupported", "a ZIP file");
  }
  // Office files are saved in this older wrapper when they have a password.
  if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    if (text.includes(Buffer.from("EncryptedPackage", "utf16le"))) stop("password");
    stop("unsupported", "an older Office file");
  }
  if (startsWith(bytes, 0x89, 0x50, 0x4e, 0x47) || startsWith(bytes, 0xff, 0xd8, 0xff) || startsWith(bytes, 0x47, 0x49, 0x46, 0x38)) stop("scan");
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!/[\u0000-\u0008\u000e-\u001f]/.test(decoded)) return "txt";
  } catch {
    // Not text either.
  }
  return stop("unsupported");
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const round = (value: number) => Math.round(value * 10) / 10;

async function readPdf(bytes: Uint8Array): Promise<Extract<Parsed, { ok: true }>> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: bytes, verbosity: 0, useSystemFonts: false }).promise.catch((error: Error) =>
    stop(error.name === "PasswordException" ? "password" : "corrupt"),
  );
  if (pdf.numPages > MAX_PAGES) stop("too_long");
  const lines: ParsedLine[] = [];
  const blank: number[] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const top = page.view[3]!;
    const { items } = await page.getTextContent();
    const rows: { y: number; height: number; parts: Part[] }[] = [];
    for (const item of items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [x, y] = [item.transform[4] as number, item.transform[5] as number];
      // Pieces of text at the same height make one line.
      let row = rows.find((each) => Math.abs(each.y - y) < 2);
      if (!row) rows.push((row = { y, height: 0, parts: [] }));
      row.height = Math.max(row.height, item.height);
      row.parts.push({ text: item.str, x, width: item.width });
    }
    if (rows.length === 0) blank.push(number);
    rows.sort((a, b) => b.y - a.y);
    rows.forEach(({ y, height, parts }, index) => {
      const joined: Part[] = [];
      for (const part of parts.sort((a, b) => a.x - b.x)) {
        const last = joined.at(-1);
        const gap = last ? part.x - (last.x + last.width) : 0;
        // Some programs print a word in several pieces. A real gap starts a new piece.
        if (last && gap < height * 0.6) {
          last.text += (gap > height * 0.12 ? " " : "") + part.text;
          last.width = part.x + part.width - last.x;
        } else joined.push({ ...part });
      }
      const pieces = joined.map(({ text, x, width }) => ({ text: tidy(text), x: round(x), width: round(width) }));
      const [first, last] = [pieces[0]!, pieces.at(-1)!];
      lines.push({
        line: `P${number}-L${index + 1}`,
        page: number,
        text: pieces.map(({ text }) => text).join(" "),
        box: { x: first.x, y: round(top - y - height), width: round(last.x + last.width - first.x), height: round(height * 1.25) },
        ...(pieces.length > 1 ? { parts: pieces } : {}),
      });
    });
    if (lines.length > MAX_LINES) stop("too_long");
  }
  if (lines.length === 0) stop("scan");
  return { ok: true, kind: "pdf", lines, notes: blank.map((page) => `Page ${page} has no text to read. It may be a scan.`) };
}

async function readSheets(bytes: Uint8Array): Promise<Extract<Parsed, { ok: true }>> {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never).catch(() => stop("corrupt"));
  const lines: ParsedLine[] = [];
  const notes: string[] = [];
  book.worksheets.forEach((sheet, index) => {
    const at = (address: string) => `${sheet.name}, cell ${address}`;
    if (sheet.state !== "visible") notes.push(`The sheet "${sheet.name}" is hidden.`);
    const merged = new Map<string, string[]>();
    sheet.eachRow((row) => {
      if (row.hidden) notes.push(`${sheet.name}, row ${row.number} is hidden.`);
      row.eachCell((cell) => {
        if (cell.isMerged && cell.master.address !== cell.address) {
          merged.set(cell.master.address, [...(merged.get(cell.master.address) ?? []), cell.address]);
          return;
        }
        let value: unknown = cell.value;
        if (value !== null && typeof value === "object" && ("formula" in value || "sharedFormula" in value)) {
          value = (value as { result?: unknown }).result;
          if (value === undefined || value === null) {
            notes.push(`${at(cell.address)} is a formula with no saved result, so its value isn't known.`);
            return;
          }
        }
        if (value !== null && typeof value === "object" && "error" in value) {
          notes.push(`${at(cell.address)} shows an error.`);
          return;
        }
        const text =
          value instanceof Date ? value.toISOString().slice(0, 10) : typeof value === "object" ? cell.text : String(value);
        if (!tidy(text)) return;
        lines.push({ line: `S${index + 1}-${cell.address}`, sheet: sheet.name, text: tidy(text) });
        if (lines.length > MAX_LINES) stop("too_long");
      });
    });
    for (const [master, covered] of merged) notes.push(`${at(master)} is merged with ${covered.join(", ")}.`);
    sheet.columns?.forEach((column) => {
      if (column.hidden) notes.push(`${sheet.name}, column ${column.letter} is hidden.`);
    });
  });
  if (lines.length === 0) stop("empty");
  return { ok: true, kind: "xlsx", lines, notes };
}

function readText(bytes: Uint8Array): Extract<Parsed, { ok: true }> {
  const rows = new TextDecoder().decode(bytes).split(/\r\n|\r|\n/).map(tidy).filter(Boolean);
  if (rows.length === 0) stop("empty");
  if (rows.length > MAX_LINES) stop("too_long");
  return { ok: true, kind: "txt", lines: rows.map((text, index) => ({ line: `P1-L${index + 1}`, page: 1, text })), notes: [] };
}

async function parse(bytes: Uint8Array, claimed: string): Promise<Parsed> {
  try {
    const kind = await kindOf(bytes);
    if (kind !== claimed) stop("disguised", NAMES[kind]);
    if (kind === "pdf") return await readPdf(bytes);
    return kind === "xlsx" ? await readSheets(bytes) : readText(bytes);
  } catch (error) {
    if (error instanceof Unreadable) return error.result;
    return { ok: false, problem: "corrupt" };
  }
}

// Libraries sometimes print to the console. Only the result may go to stdout.
console.log = console.info = console.debug = console.error;

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const result = await parse(new Uint8Array(Buffer.concat(chunks)), process.argv[2] ?? "");
process.stdout.write(JSON.stringify(result), () => process.exit(0));
