import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Ask } from "@/agents/llm";
import { loadRecorded, readerSettings } from "@/worker/reader";
import type { ReaderOutput } from "@/agents/reader";
import type { RecordedReading, ReaderService } from "@/server/files/reading";
import type { Sample } from "@/server/workspaces/reference-data";

export const TEST_SETTINGS = { model: "claude-sonnet-5-6", effort: "low" } as const;

/** What the real model said about a demo file. */
export const recordedReplies = (sample: Sample) =>
  (JSON.parse(readFileSync(path.join(process.cwd(), "data", "recorded", `${sample}.json`), "utf8")) as RecordedReading).outputs as ReaderOutput[];

/** The saved answers to a sample's suggested questions, in the order they're suggested. */
export function savedAnswers(sample: Sample): string[] {
  const saved = z.array(z.object({ turn: z.object({ content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })) }) }));
  return saved
    .parse(JSON.parse(readFileSync(path.join(process.cwd(), "data", "recorded", "agents", `${sample}.json`), "utf8")))
    .flatMap(({ turn }) => turn.content.flatMap(({ text }) => (text ? [z.looseObject({ found: z.boolean().optional(), text: z.string().optional() }).parse(JSON.parse(text))] : [])))
    .flatMap(({ found, text }) => (found && text ? [text] : []));
}

/** A model that gives these replies in order, and remembers everything it was sent. */
export function scripted(...replies: (Partial<ReaderOutput> | Error)[]) {
  const requests: string[] = [];
  const ask: Ask = async ({ schema, messages, system }) => {
    requests.push(JSON.stringify({ system, messages }));
    const reply = replies[Math.min(requests.length, replies.length) - 1];
    if (reply instanceof Error) throw reply;
    const output = schema.parse({ readings: [], tables: [], unclear: [], instructions: [], businesses: [], ...reply });
    return { output, usage: { inputTokens: 1_000, outputTokens: 100 }, message: { role: "assistant", content: JSON.stringify(output) } };
  };
  return { ask, requests };
}

export const readerWith = (ask: Ask, changes: Partial<ReaderService> = {}): ReaderService => ({
  ask,
  settings: TEST_SETTINGS,
  enabled: true,
  dailyLimitUsd: 1_000_000,
  pollMs: 50,
  ...changes,
});

/** What the sample brokers' replies say, as a model would read them. */
const REPLIES = [
  { says: "was built in 1994", readings: [["locations.2.yearBuilt", "1994", "1994"]] },
  { says: "the correct total is $9,650,000", readings: [["values.statedTotal", "$9,650,000", "9650000"]] },
  { says: "There was one claim, for $310,000", readings: [["application.claims.count", "one", "1"], ["application.claims.total", "$310,000", "310000"]] },
] as const;

/**
 * Real recorded readings of the demo files, and a stand-in for the model once a reply has arrived.
 * Every check on the readings still runs, and nothing leaves this machine.
 */
export function standInReader(): ReaderService {
  const recorded = loadRecorded();
  const ask: Ask = async ({ schema, messages }) => {
    const text = String(messages[0]!.content);
    const file = [...recorded.values()]
      .map(({ outputs }) => outputs as ReaderOutput[])
      .find(([first]) => first!.readings.some(({ key, printed }) => key === "insured.name" && text.includes(printed)));
    if (!file) throw new Error("No recorded reading matches this file.");
    const output = file[Math.min((messages.length - 1) / 2, file.length - 1)]!;
    const answers = [...text.matchAll(/^([EN]\d+-L\d+): (.+)$/gm)].flatMap(([, source, line]) =>
      REPLIES.filter(({ says }) => line!.includes(says)).flatMap(({ readings }) =>
        readings.map(([key, printed, value]) => ({ key, printed, value, source: source!, unit: "one" as const, unitSource: null })),
      ),
    );
    return {
      output: schema.parse({ ...output, readings: [...output.readings, ...answers] }),
      usage: { inputTokens: 1_000, outputTokens: 100 },
      message: { role: "assistant", content: "stand-in" },
    };
  };
  return { ask, settings: readerSettings({} as NodeJS.ProcessEnv), enabled: true, dailyLimitUsd: 1_000_000, pollMs: 50, recorded };
}

/** For tests that need a worker but not a model. */
export const noReader = (): ReaderService =>
  readerWith(async () => {
    throw new Error("This test didn't expect the model to be asked.");
  }, { enabled: false });
