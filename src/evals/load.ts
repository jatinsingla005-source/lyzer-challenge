import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type SavedQuality, savedQualitySchema } from "./quality";
import { type SavedRun, savedRunSchema } from "./run";

export const EVALS = path.join(process.cwd(), "data", "evals");

const readAll = <T>(folder: string, read: (value: unknown) => T): T[] =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => read(JSON.parse(readFileSync(path.join(folder, name), "utf8"))))
    : [];

/** Every saved run. No score is kept anywhere else. */
export const loadRuns = (folder = EVALS): SavedRun[] => readAll(folder, (value) => savedRunSchema.parse(value));

export const QUALITY = path.join(EVALS, "quality");
/** Every saved test of the writing and the feedback, oldest first. */
export const loadQuality = (folder = QUALITY): SavedQuality[] =>
  readAll(folder, (value) => savedQualitySchema.parse(value)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
