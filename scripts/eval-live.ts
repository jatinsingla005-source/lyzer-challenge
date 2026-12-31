import { spawnSync } from "node:child_process";
import { requireVariable } from "@/config/environment";
import { type Ask, claude, claudeTurns, type TakeTurn } from "@/agents/llm";
import { copilotAgents, RequestCheck } from "@/evals/copilot";
import type { SavedRun } from "@/evals/run";
import { agentsHashOf } from "@/evals/runner";
import { connect, type Database } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import type { ReaderService } from "@/server/files/reading";
import { webQueue } from "@/server/jobs/queues";
import { analysisSettings, readerSettings } from "@/worker/reader";
import { connectCopilot } from "./copilot/connect";
import { localDatabaseUrl } from "./local-database";

export const git = (...args: string[]) => {
  const { status, stdout } = spawnSync("git", args, { encoding: "utf8" });
  if (status !== 0) throw new Error("Couldn't read the git status, so nothing was run.");
  return stdout.trimEnd();
};

/** Saved runs don't change what's tested. */
export const unsavedFiles = () => git("status", "--porcelain").split("\n").filter((line) => line && !line.slice(3).startsWith("data/evals/")).map((line) => line.slice(3));

export function limitFrom(value: string | undefined): number {
  const limitUsd = Number(value);
  if (!(limitUsd > 0)) throw new Error("Say how many dollars this may cost, such as --limit 3.");
  return limitUsd;
}

export function currentAgents() {
  const { analyst, checker, drafter, answerer } = analysisSettings();
  const settings = { reader: readerSettings(), analyst, checker, drafter, answerer };
  return { settings, agentsHash: agentsHashOf(settings) };
}

export type Route = SavedRun["route"];
interface Models {
  ask: Ask;
  turn: TakeTurn;
  stop: () => Promise<void>;
  /** What the connection changed on the way. Anything here means the test didn't test the product. */
  differences: () => string[];
}

/** The Claude API is what the product uses, so there's nothing to compare. */
async function connectModels(route: Route): Promise<Models> {
  if (route === "api") {
    const key = requireVariable("ANTHROPIC_API_KEY");
    return { ask: claude(key), turn: claudeTurns(key), stop: async () => {}, differences: () => [] };
  }
  const check = new RequestCheck();
  const { client, stop } = await connectCopilot(check);
  return { ...copilotAgents(client, check), stop, differences: () => [...new Set(check.differences)] };
}

/** Connects the product's own agents to the models, with a database of their own. */
export async function withLiveAgents<T>(route: Route, checkerEnabled: boolean, work: (live: { db: Database; service: ReaderService; ask: Ask }) => Promise<T>): Promise<T> {
  const { reader, ...others } = currentAgents().settings;
  const url = localDatabaseUrl();
  await migrateDatabase(url);
  const db = connect(url, 10);
  const { ask, turn, stop, differences } = await connectModels(route);
  // The limit is kept by the run itself, so the live product's own daily limit doesn't apply.
  const service: ReaderService = {
    ask,
    settings: reader,
    enabled: true,
    dailyLimitUsd: Number.MAX_SAFE_INTEGER,
    analysis: { turn, ...others, checkerEnabled },
    recorded: new Map(),
  };
  try {
    const result = await work({ db, service, ask });
    if (differences().length) throw new Error(`This didn't test the product, so nothing was saved. ${differences().join(" ")}`);
    return result;
  } finally {
    await stop();
    await (await webQueue()).stop();
    await db.$client.end();
  }
}
