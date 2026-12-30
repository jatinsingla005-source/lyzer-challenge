import { spawn } from "node:child_process";
import path from "node:path";
import { kindFromName, MAX_FILE_BYTES, type Parsed } from "./types";

const MAX_OUTPUT = 64 * 1024 * 1024;
const TIME_LIMIT_MS = 30_000;
const MEMORY_MB = 512;

const OTHERS: Record<string, string> = {
  ".docx": "a Word document",
  ".doc": "a Word document",
  ".xls": "an older Excel file",
  ".png": "a picture",
  ".jpg": "a picture",
  ".jpeg": "a picture",
};

export interface Isolated {
  code: number | null;
  timedOut: boolean;
  /** It was stopped for using too much memory or writing too much. */
  overLimit: boolean;
  output: Buffer;
  errors: string;
}

/**
 * Runs one script with nothing it doesn't need: an empty environment, no network, no other
 * processes, and only the parser and its libraries to read. Node calls its permission model a
 * seat belt and not a wall, so a real deployment would put a container around this as well.
 */
export function runIsolated(script: string, args: string[], input: Uint8Array, timeLimit = TIME_LIMIT_MS): Promise<Isolated> {
  const root = process.cwd();
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${path.join(root, "node_modules")}/*`,
        `--allow-fs-read=${path.join(root, "src", "parser")}/*`,
        `--allow-fs-read=${path.join(root, "package.json")}`,
        `--max-old-space-size=${MEMORY_MB}`,
        "--no-warnings",
        script,
        ...args,
      ],
      { cwd: path.join(root, "src", "parser"), env: {} as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] },
    );
    const chunks: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    let errors = "";
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeLimit);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (errors.length < 10_000) errors += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, overLimit: size > MAX_OUTPUT || /heap out of memory|allocation failed/i.test(errors), output: Buffer.concat(chunks), errors });
    });
    // A child that stops early closes its input. Its exit code already says so.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/** Reads one file into numbered lines, or says why it can't. A broken file is never an error here. */
export async function parseFile(name: string, content: Uint8Array): Promise<Parsed> {
  if (content.length > MAX_FILE_BYTES) return { ok: false, problem: "too_big" };
  const claimed = kindFromName(name);
  if (!claimed) return { ok: false, problem: "unsupported", found: OTHERS[path.extname(name).toLowerCase()] };
  const { code, timedOut, overLimit, output } = await runIsolated(path.join(process.cwd(), "src", "parser", "child.ts"), [claimed], content);
  if (timedOut) return { ok: false, problem: "too_slow" };
  if (overLimit) return { ok: false, problem: "too_long" };
  if (code !== 0) throw new Error(`The parser stopped with code ${code}.`);
  return JSON.parse(output.toString()) as Parsed;
}
