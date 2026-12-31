import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { claude, claudeTurns } from "@/agents/llm";
import type { RecordedTurn } from "@/agents/recorded";
import type { VariableName } from "@/config/environment";
import type { AnalysisService } from "@/server/files/analysis";
import type { ReaderService, RecordedReading } from "@/server/files/reading";

const recordedSchema: z.ZodType<RecordedReading> = z.strictObject({
  hash: z.string().length(64),
  recordedAt: z.iso.datetime(),
  model: z.string(),
  effort: z.enum(["low", "medium", "high"]),
  promptVersion: z.string(),
  outputs: z.array(z.unknown()).min(1),
  usage: z.strictObject({ inputTokens: z.int(), outputTokens: z.int() }),
});

/** Real replies from the model for the demo's own files, saved earlier. The product says when they were recorded. */
export function loadRecorded(folder = path.join(process.cwd(), "data", "recorded")): Map<string, RecordedReading> {
  if (!existsSync(folder)) return new Map();
  const all = readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .map((name) => recordedSchema.parse(JSON.parse(readFileSync(path.join(folder, name), "utf8"))));
  return new Map(all.map((reading) => [reading.hash, reading]));
}

export const readerSettings = (source: NodeJS.ProcessEnv = process.env) => ({
  model: source.MODEL_READER || "claude-sonnet-5-6",
  effort: "low" as const,
});

const turnSchema: z.ZodType<RecordedTurn> = z.strictObject({
  hash: z.string().length(64),
  recordedAt: z.iso.datetime(),
  turn: z.strictObject({
    // Sent back to the model unchanged, so nothing in it is altered here.
    content: z.array(z.custom<RecordedTurn["turn"]["content"][number]>((block) => typeof block === "object" && block !== null)),
    calls: z.array(z.strictObject({ id: z.string(), name: z.string(), input: z.unknown() })),
    usage: z.strictObject({ inputTokens: z.int(), outputTokens: z.int(), cacheWriteTokens: z.int().optional(), cacheReadTokens: z.int().optional() }),
  }),
});

/** Real turns from the other agents for the demo's own files, one per exact request. */
export function loadRecordedTurns(folder = path.join(process.cwd(), "data", "recorded", "agents")): Map<string, RecordedTurn> {
  if (!existsSync(folder)) return new Map();
  const all = readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => z.array(turnSchema).parse(JSON.parse(readFileSync(path.join(folder, name), "utf8"))));
  return new Map(all.map((turn) => [turn.hash, turn]));
}

export const analysisSettings = (source: NodeJS.ProcessEnv = process.env): Omit<AnalysisService, "turn" | "recorded"> => ({
  analyst: { model: source.MODEL_ANALYST || "claude-sonnet-5-6", effort: "medium" },
  checker: { model: source.MODEL_CHECKER || "claude-opus-5-6", effort: "medium" },
  drafter: { model: source.MODEL_DRAFTER || "claude-sonnet-5-6", effort: "low" },
  answerer: { model: source.MODEL_ANSWERER || "claude-sonnet-5-6", effort: "low" },
  checkerEnabled: source.CHECKER_ENABLED !== "false",
});

/** The agents as the live worker runs it. Switching the agents off also stops the recorded readings. */
export function readerFromSettings(source: NodeJS.ProcessEnv = process.env): ReaderService {
  const value = (name: VariableName) => source[name] || undefined;
  const key = value("ANTHROPIC_API_KEY");
  const enabled = value("AGENTS_ENABLED") !== "false" && key !== undefined;
  return {
    ask: claude(key ?? ""),
    settings: readerSettings(source),
    enabled,
    dailyLimitUsd: Number(value("DAILY_SPEND_LIMIT_USD") ?? 10),
    analysis: { turn: claudeTurns(key ?? ""), ...analysisSettings(source), ...(enabled ? { recorded: loadRecordedTurns() } : {}) },
    ...(enabled ? { recorded: loadRecorded() } : {}),
  };
}
