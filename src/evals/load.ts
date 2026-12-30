import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type SavedRun, savedRunSchema } from "./run";

export const EVALS = path.join(process.cwd(), "data", "evals");

/** Every saved run. No score is kept anywhere else. */
export function loadRuns(folder = EVALS): SavedRun[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => savedRunSchema.parse(JSON.parse(readFileSync(path.join(folder, name), "utf8"))));
}
