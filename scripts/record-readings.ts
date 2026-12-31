import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, asc, eq, gte } from "drizzle-orm";
import { requireVariable } from "@/config/environment";
import { differences } from "@/evals/grade";
import { askSuggested } from "@/evals/questions";
import { readBack } from "@/evals/runner";
import { type Ask, claude, claudeTurns, costMicros, type TakeTurn, type Usage } from "@/agents/llm";
import { hashOf } from "@/agents/reader";
import { READER_PROMPT_VERSION } from "@/agents/reader/prompt";
import { type RecordedTurn, turnHash } from "@/agents/recorded";
import { connect } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import { agentRuns, submissions, users } from "@/server/database/schema";
import { materialOf } from "@/server/files/material";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { REPLIES } from "@/server/files/sample-reply";
import { webQueue } from "@/server/jobs/queues";
import { createWorkspace } from "@/server/workspaces/create";
import { type Sample, SAMPLES } from "@/server/workspaces/reference-data";
import { analysisSettings, loadRecorded, loadRecordedTurns, readerSettings } from "@/worker/reader";
import { askAndAnswer, asPerson } from "../tests/support/workspace";
import { loadCases } from "./data/load";
import { localDatabaseUrl } from "./local-database";

/**
 * Prepares the demo's own files with the real models, in the same way the worker does, and keeps the
 * replies, with the answers to the questions each finished report suggests. A file whose sample broker answers is recorded again after the answer. Anything whose recording still matches exactly costs nothing.
 * Each result is compared with the answer key. It never starts another sample past the limit.
 */
const LIMIT_USD = 6;
const truths = new Map(loadCases("demo").map((truth) => [truth.id, truth]));
const url = localDatabaseUrl();
await migrateDatabase(url);
const db = connect(url, 2);
const live = claude(requireVariable("ANTHROPIC_API_KEY"));
const liveTurn = claudeTurns(requireVariable("ANTHROPIC_API_KEY"));
const settings = readerSettings();
const turnsFolder = path.join("data", "recorded", "agents");
mkdirSync(turnsFolder, { recursive: true });
const wanted = process.argv.slice(2) as Sample[];
let spent = 0;
let mistakes = 0;

/** One round of one file, recorded under its own name. */
async function record(name: string, workspaceId: string, submissionId: string): Promise<void> {
  const load = async () => {
    const [file] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, submissionId)));
    return file!;
  };
  const file = await load();
  const outputs: unknown[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const ask: Ask = async (request) => {
    const answer = await live(request);
    outputs.push(answer.output);
    usage.inputTokens += answer.usage.inputTokens;
    usage.outputTokens += answer.usage.outputTokens;
    return answer;
  };
  const turns: RecordedTurn[] = [];
  let newTurns = 0;
  const turn: TakeTurn = async (request) => {
    const taken = { hash: turnHash(request), recordedAt: new Date().toISOString(), turn: await liveTurn(request) };
    turns.push(taken);
    newTurns += 1;
    return taken.turn;
  };
  // Keeps only the turns this file really used, so old ones don't pile up.
  const recorded = new (class extends Map<string, RecordedTurn> {
    override get(hash: string) {
      const found = super.get(hash);
      if (found) turns.push(found);
      return found;
    }
  })(loadRecordedTurns());
  const started = new Date();
  const job = { workspaceId, submissionId, preparation: file.preparation };
  const service: ReaderService = { ask, settings, enabled: true, dailyLimitUsd: 5, recorded: loadRecorded(), analysis: { turn, ...analysisSettings(), recorded } };
  await prepareFile(db, job, service);
  const after = await load();
  const found = await readBack(db, after);
  const wrong = differences(truths.get(name.replace(/\.reply$/, ""))!, found, name.endsWith(".reply"));
  mistakes += wrong.length;
  console.log(`${name}: ${wrong.length ? "DIFFERENT from the answer key" : "matches the answer key"}, recommends ${found.advice?.recommendation ?? "nothing yet"}${outputs.length ? "" : " (already read)"}`);
  for (const each of wrong) console.log(`  ${each}`);
  if (after.status === "ready_to_send") {
    const [assistant] = await db.select().from(users).where(and(eq(users.workspaceId, workspaceId), eq(users.role, "assistant")));
    for (const { question, answer } of await askSuggested(db, asPerson(assistant!), after, service)) {
      if (!answer?.found) mistakes += 1;
      console.log(`  ${question} ${answer?.text ?? "NOT ANSWERED"}`);
    }
  }
  const runs = await db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.submissionId, submissionId), gte(agentRuns.startedAt, started)))
    .orderBy(asc(agentRuns.startedAt));
  for (const { agent, status, problem, costMicros: cost } of runs) {
    console.log(`  ${agent}: ${status}${problem ? ` (${problem})` : ""}, $${(cost / 1e6).toFixed(3)}`);
    if (agent !== "reader") spent += cost;
  }
  if (newTurns) writeFileSync(path.join(turnsFolder, `${name}.json`), `${JSON.stringify(turns, null, 1)}\n`);
  if (!outputs.length) return;
  const hash = hashOf(await materialOf(db, after), settings);
  const reading = { hash, recordedAt: new Date().toISOString(), ...settings, promptVersion: READER_PROMPT_VERSION, outputs, usage };
  writeFileSync(path.join("data", "recorded", `${name}.json`), `${JSON.stringify(reading, null, 1)}\n`);
  spent += costMicros(settings.model, usage);
}

for (const sample of wanted.length ? wanted : SAMPLES) {
  if (spent / 1e6 >= LIMIT_USD) {
    console.log(`Stopped before ${sample}, because $${LIMIT_USD} has been spent. Run it again to carry on.`);
    mistakes += 1;
    break;
  }
  const workspace = await createWorkspace(db, { samples: [sample] });
  const [file] = await db.select().from(submissions).where(eq(submissions.workspaceId, workspace.id)).orderBy(asc(submissions.reference));
  await record(sample, workspace.id, file!.id);
  if (!REPLIES.includes(sample)) continue;
  const [assistant] = await db.select().from(users).where(and(eq(users.workspaceId, workspace.id), eq(users.role, "assistant")));
  await askAndAnswer(db, asPerson(assistant!), file!);
  await record(`${sample}.reply`, workspace.id, file!.id);
}
console.log(`Spent $${(spent / 1e6).toFixed(3)}. ${mistakes ? "Something needs a look before you deploy." : "Everything matches."}`);
if (mistakes) process.exitCode = 1;
await (await webQueue()).stop();
await db.$client.end();
