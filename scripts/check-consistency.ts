import { asc, desc, eq } from "drizzle-orm";
import { requireVariable } from "@/config/environment";
import { claude, claudeTurns } from "@/agents/llm";
import { connect } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { agentRuns, recommendations, submissions } from "@/server/database/schema";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { webQueue } from "@/server/jobs/queues";
import { createWorkspace } from "@/server/workspaces/create";
import type { Sample } from "@/server/workspaces/reference-data";
import { analysisSettings, loadRecorded, loadRecordedTurns, readerSettings } from "@/worker/reader";
import { localDatabaseUrl } from "./local-database";

/**
 * Reads and judges the same files again with the real models, to see whether they reach the same
 * group and recommendation each time. The first time is the recorded one. It costs money, so it
 * stops before the budget. The Checker is left out, because it never chooses the recommendation.
 */
const FILES: Sample[] = ["demo-01-lakefront", "demo-05-benning", "demo-06-tolland", "demo-07-kessler", "demo-08-ridgeway"];
const TIMES = 3;
const budget = Number(process.argv[2]);
if (!(budget > 0)) throw new Error("Say how many dollars this may cost, such as 1.50.");

const url = localDatabaseUrl();
await migrateDatabase(url);
const db = connect(url, 10);
const key = requireVariable("ANTHROPIC_API_KEY");
let spent = 0;

async function once(sample: Sample, recorded: boolean): Promise<string> {
  const workspace = await createWorkspace(db, { samples: [sample] });
  const [file] = await db.select().from(submissions).where(eq(submissions.workspaceId, workspace.id)).orderBy(asc(submissions.reference));
  const analysis = { turn: claudeTurns(key), ...analysisSettings(), ...(recorded ? { recorded: loadRecordedTurns() } : { checkerEnabled: false }) };
  const service: ReaderService = {
    ask: claude(key), settings: readerSettings(), enabled: true, dailyLimitUsd: 10, analysis, recorded: recorded ? loadRecorded() : new Map(),
  };
  const outcome = await prepareFile(db, { workspaceId: workspace.id, submissionId: file!.id, preparation: file!.preparation }, service).catch((error: Error) => error.message);
  const runs = await db.select().from(agentRuns).where(eq(agentRuns.submissionId, file!.id));
  spent += runs.reduce((total, { costMicros }) => total + costMicros, 0) / 1e6;
  const [after] = await db.select().from(submissions).where(eq(submissions.id, file!.id));
  const [advice] = await db.select().from(recommendations).where(eq(recommendations.submissionId, file!.id)).orderBy(desc(recommendations.revision)).limit(1);
  return outcome === "prepared" ? `${after!.group}, ${after!.failedRules.join(" ") || "nothing failed"}, ${advice?.recommendation}` : `Failed: ${outcome}`;
}

const answers = new Map<Sample, string[]>(FILES.map((sample) => [sample, []]));
let dearest = 0;
for (let time = 0; time < TIMES; time += 1) {
  if (spent + dearest > budget) {
    console.log(`Stopped after ${time} of ${TIMES} times to stay under $${budget}.`);
    break;
  }
  const before = spent;
  await Promise.all(FILES.map(async (sample) => answers.get(sample)!.push(await once(sample, time === 0))));
  dearest = Math.max(dearest, spent - before);
}
for (const [sample, given] of answers) console.log(`${new Set(given).size === 1 ? "same" : "DIFFERENT"}  ${sample}: ${[...new Set(given)].join("  |  ")}  (${given.length} times)`);
console.log(`Spent $${spent.toFixed(3)}.`);
if ([...answers.values()].some((given) => new Set(given).size > 1)) process.exitCode = 1;
await (await webQueue()).stop();
await db.$client.end();
