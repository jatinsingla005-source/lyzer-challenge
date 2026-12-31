import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseFile, runIsolated } from "@/parser";
import { MAX_FILE_BYTES } from "@/parser/types";
import { type ParsedLine, problemText } from "@/parser/types";
import { DATA } from "../../scripts/data/load";
import type { Manifest } from "../../scripts/data/render";
import { difficultFiles } from "../../scripts/data/render/difficult";

const DELMAR = join(DATA, "generated", "demo", "demo-02-delmar");
let difficult: Map<string, Uint8Array>;
beforeAll(async () => void (difficult = await difficultFiles()));

async function read(name: string, bytes = difficult.get(name)!) {
  const parsed = await parseFile(name, bytes);
  if (!parsed.ok) throw new Error(problemText(name, parsed.problem, parsed.found));
  return parsed;
}
async function problemWith(name: string, bytes = difficult.get(name)!) {
  const parsed = await parseFile(name, bytes);
  return parsed.ok ? undefined : problemText(name, parsed.problem, parsed.found);
}
const textAt = (lines: ParsedLine[], id: string) => lines.find(({ line }) => line === id)?.text;

describe("reading files into numbered lines", () => {
  it("finds every fact in Delmar's documents at the place in the answer key", async () => {
    const { files, facts } = JSON.parse(readFileSync(join(DELMAR, "manifest.json"), "utf8")) as Manifest;
    for (const { document, name } of files) {
      const { lines } = await read(name, readFileSync(join(DELMAR, name)));
      expect(new Set(lines.map(({ line }) => line)).size).toBe(lines.length);
      for (const { place, key } of facts.filter((fact) => fact.document === document)) {
        if ("cell" in place) expect(textAt(lines, `S1-${place.cell}`), key).toBeTruthy();
        else if ("lines" in place) {
          const texts = lines.filter(({ page }) => page === place.page).map(({ text }) => text);
          expect(texts.slice(texts.indexOf(place.lines[0]!), texts.indexOf(place.lines[0]!) + place.lines.length), key).toEqual(place.lines);
        } else if ("page" in place) expect(lines.filter(({ page }) => page === place.page).map(({ text }) => text), key).toContain(place.line);
      }
    }
  });

  it("gives each printed line its position on the page, and its pieces from left to right", async () => {
    const { lines } = await read("application.pdf", readFileSync(join(DELMAR, "application.pdf")));
    const insured = lines.find(({ text }) => text === "Named insured Delmar Print Works Inc")!;
    expect(insured.parts!.map(({ text }) => text)).toEqual(["Named insured", "Delmar Print Works Inc"]);
    expect(insured.box!.x).toBe(48);
    const tops = lines.filter(({ page }) => page === 1).map(({ box }) => box!.y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  it("reads plain text a line at a time", async () => {
    const { lines } = await read("notes.txt", new TextEncoder().encode("First line\r\n\r\nSecond line\n"));
    expect(lines).toEqual([
      { line: "P1-L1", page: 1, text: "First line" },
      { line: "P1-L2", page: 1, text: "Second line" },
    ]);
  });
});

describe("difficult documents", () => {
  it("keeps the note that values are in thousands", async () => {
    const { lines } = await read("values-in-thousands.xlsx");
    expect(textAt(lines, "S1-A2")).toBe("All values in $000s");
    expect(textAt(lines, "S1-H5")).toBe("5000");
  });

  it("says when a sheet is hidden", async () => {
    const { lines, notes } = await read("hidden-sheet.xlsx");
    expect(notes).toEqual(['The sheet "Last year" is hidden.']);
    expect(textAt(lines, "S2-B1")).toBe("6100000");
  });

  it("says when a formula has no saved result, and never makes one up", async () => {
    const { lines, notes } = await read("formula-without-result.xlsx");
    expect(notes).toEqual(["Locations, cell H5 is a formula with no saved result, so its value isn't known."]);
    expect(textAt(lines, "S1-H5")).toBeUndefined();
  });

  it("reads a merged cell once and says what it covers", async () => {
    const { lines, notes } = await read("merged-cells.xlsx");
    expect(notes).toEqual(["Locations, cell B5 is merged with B6."]);
    expect(textAt(lines, "S1-B5")).toBe("OH");
    expect(textAt(lines, "S1-B6")).toBeUndefined();
  });

  it("reads all 150 locations", async () => {
    const { lines } = await read("150-locations.xlsx");
    expect(lines.filter(({ line }) => /^S1-A\d+$/.test(line))).toHaveLength(152);
  });

  it.each([
    ["password.pdf", "password.pdf is protected with a password, so it can't be opened."],
    ["corrupt.pdf", "corrupt.pdf is damaged and can't be opened."],
    ["scan.pdf", "scan.pdf is a scan or a photo, with no text to read."],
    ["word-file.docx", "word-file.docx is a Word document. Only PDF, XLSX and TXT files can be read."],
  ])("names %s and says what's wrong with it", async (name, message) => {
    expect(await problemWith(name)).toBe(message);
  });

  it("isn't fooled by a file with the wrong ending", async () => {
    const sheet = difficult.get("merged-cells.xlsx")!;
    expect(await problemWith("application.pdf", sheet)).toBe("application.pdf isn't really a PDF file. It looks like a spreadsheet.");
    expect(await problemWith("values.xlsx", difficult.get("dated-last-year.pdf")!)).toBe("values.xlsx isn't really an XLSX file. It looks like a PDF.");
    expect(await problemWith("application.pdf", difficult.get("word-file.docx")!)).toContain("is a Word document");
  });

  it("refuses empty files and files over 10 MB", async () => {
    expect(await problemWith("empty.txt", new Uint8Array())).toBe("empty.txt is empty.");
    expect(await problemWith("big.txt", new Uint8Array(MAX_FILE_BYTES + 1))).toBe("big.txt is larger than 10 MB.");
  });

  it("refuses a small file that unpacks into a huge one", async () => {
    const { zipSync } = await import("fflate");
    const bomb = zipSync({ "xl/workbook.xml": new Uint8Array(120 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(await problemWith("values.xlsx", bomb)).toBe("values.xlsx is too long to read automatically.");
  });
});

describe("the parser's process", () => {
  // Scripts must sit where the parser may read, or they'd fail before trying anything.
  const folder = mkdtempSync(join(process.cwd(), "src", "parser", "escape-"));
  const secret = join(mkdtempSync(join(tmpdir(), "ledger-")), "secret.txt");
  writeFileSync(secret, "secret");
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  async function attempt(code: string, timeLimit?: number) {
    const script = join(folder, `${crypto.randomUUID()}.mjs`);
    writeFileSync(script, `const say = (value) => process.stdout.write(String(value));\n${code}`);
    const { output, ...rest } = await runIsolated(script, [], new Uint8Array(), timeLimit);
    return { ...rest, output: output.toString() };
  }

  it("can't read the environment", async () => {
    process.env.PARSER_TEST_SECRET = "secret";
    const { output } = await attempt("say(JSON.stringify(process.env));");
    delete process.env.PARSER_TEST_SECRET;
    // macOS adds this one itself. Nothing of ours gets through.
    expect(Object.keys(JSON.parse(output)).filter((name) => !name.startsWith("__CF"))).toEqual([]);
  });

  it("can't read or write files outside its folder", async () => {
    const tries = [`readFileSync(${JSON.stringify(secret)})`, `readFileSync(${JSON.stringify(join(process.cwd(), ".env.example"))})`, `writeFileSync(${JSON.stringify(secret)}, "x")`];
    for (const each of tries) {
      const { output } = await attempt(`import { readFileSync, writeFileSync } from "node:fs"; try { ${each}; say("got through"); } catch (error) { say(error.code); }`);
      expect(output, each).toBe("ERR_ACCESS_DENIED");
    }
    expect(readFileSync(secret, "utf8")).toBe("secret");
  });

  it("can't reach the network or start another program", async () => {
    let reached = false;
    const server = createServer((_, response) => {
      reached = true;
      response.end("hello");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const web = await attempt(`try { await fetch("http://127.0.0.1:${port}"); say("got through"); } catch { say("stopped"); }`);
    const program = await attempt(`import { spawnSync } from "node:child_process"; try { spawnSync("ls"); say("got through"); } catch (error) { say(error.code); }`);
    server.close();
    expect(web.output).toBe("stopped");
    expect(reached).toBe(false);
    expect(program.output).toBe("ERR_ACCESS_DENIED");
  });

  it("is stopped when it takes too long or uses too much memory", async () => {
    expect(await attempt("while (true) {}", 300)).toMatchObject({ timedOut: true });
    expect(await attempt("const all = []; while (true) all.push(new Array(1e6).fill(Math.random()));")).toMatchObject({ overLimit: true });
  });
});
