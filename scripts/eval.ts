import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ANALYST_PROMPT_VERSION } from "@/agents/analyst";
import { CHECKER_PROMPT_VERSION } from "@/agents/checker";
import { DRAFTER_PROMPT_VERSION } from "@/agents/drafter";
import { READER_PROMPT_VERSION } from "@/agents/reader/prompt";
import { CASE_SETS } from "@/domain/case-truth";
import { evalCase } from "@/evals/cases";
import { copilotAgents, RequestCheck } from "@/evals/copilot";
import { failuresIn, labelled, measure, practiceRounds, spentOn, whyNot, whyNotRetry, withRetried } from "@/evals/grade";
import { EVALS, loadRuns } from "@/evals/load";
import { type SavedRun, savedRunSchema } from "@/evals/run";
import { agentsHashOf, RESERVE_USD, runCases } from "@/evals/runner";
import { connect } from "@/server/database/client";
import { migrateDatabase } from "@/server/database/migrate";
import type { ReaderService } from "@/server/files/reading";
import { webQueue } from "@/server/jobs/queues";
import { referenceData } from "@/server/workspaces/reference-data";
import { analysisSettings, readerSettings } from "@/worker/reader";
import { connectCopilot } from "./copilot/connect";
import { loadCases } from "./data/load";
import { localDatabaseUrl } from "./local-database";

/**
 * Sends test submissions through the real product and grades the results against known answers.
 *
 *   npm run eval -- try practice-01-tillerman
 *   npm run eval -- practice --limit 3 --change "What's different this time"
 *   npm run eval -- final --limit 3 --change "The final test" [--no-checker]
 *   npm run eval -- retry practice-1 --limit 1 --because "Why the test was cut off"
 *   npm run eval -- report practice-1
 *   npm run eval -- review practice-1 --by "Name" [--missed practice-13-dunmore,practice-14-verity]
 *
 * Tests run through GitHub Copilot, with the sign-in on this computer. They never use the Claude account,
 * which is kept for the product itself. Install the connection first: npm ci --prefix scripts/copilot
 *
 * The first four use Copilot credits. The limit is worked out at Claude API prices, and never passed.
 * "try" runs one submission and saves nothing. A retry only runs submissions that ended without any answer.
 * The last two only read what was saved.
 */
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { limit: { type: "string" }, change: { type: "string" }, because: { type: "string" }, "no-checker": { type: "boolean", default: false }, by: { type: "string" }, missed: { type: "string" } },
});
const [command, name] = positionals;
const saved = loadRuns();

const save = (run: SavedRun) => {
  mkdirSync(EVALS, { recursive: true });
  writeFileSync(path.join(EVALS, `${run.name}.json`), `${JSON.stringify(savedRunSchema.parse(run), null, 2)}\n`);
};

function report(run: SavedRun): void {
  console.log(`\n${run.name}: ${run.change}`);
  console.log(`Commit ${run.commit.slice(0, 7)}, rules version ${run.guideVersion}, Checker ${run.checker ? "on" : "off"}, ${run.cases.length} submissions, ${run.route === "copilot" ? `run through GitHub Copilot, worth about ${spentOn(run)} at API prices` : `${spentOn(run)} spent on the Claude API`}.`);
  if (run.interrupted) console.log(`Cut off: ${run.interrupted.because}. Run again: ${run.interrupted.cases.map(({ id }) => id).join(", ")}.`);
  if (run.status === "stopped") return console.log("It reached its spending limit before every submission was tested, so it has no score.");
  for (const { name, target, value, met } of measure(run)) console.log(`${met === undefined ? "    " : met ? "ok  " : "MISS"}  ${name}: ${value} (target: ${target})`);
  const failures = failuresIn(run);
  console.log(failures.length ? `\n${failures.length} failures` : "\nNo failures");
  for (const { cause, id, what, where, expected, actual } of failures) {
    console.log(`\n[${cause}] ${id}${what && `: ${what}`}\n  expected: ${expected}\n  actual:   ${actual}${where.map((line) => `\n  line:     ${line}`).join("")}`);
  }
}

const find = () => {
  const run = saved.find((each) => each.name === name);
  if (!run) throw new Error(`There's no saved run called ${name}. Saved: ${saved.map((each) => each.name).join(", ") || "none"}.`);
  return run;
};

const git = (...args: string[]) => {
  const { status, stdout } = spawnSync("git", args, { encoding: "utf8" });
  if (status !== 0) throw new Error("Couldn't read the git status, so nothing was run.");
  return stdout.trimEnd();
};

/** Saved runs don't change what's tested. */
const unsavedFiles = () => git("status", "--porcelain").split("\n").filter((line) => line && !line.slice(3).startsWith("data/evals/")).map((line) => line.slice(3));

function limit(): number {
  const limitUsd = Number(values.limit);
  if (!(limitUsd > 0)) throw new Error("Say how many dollars this may cost, such as --limit 3.");
  return limitUsd;
}

function currentAgents() {
  const { analyst, checker, drafter } = analysisSettings();
  const settings = { reader: readerSettings(), analyst, checker, drafter };
  return { settings, agentsHash: agentsHashOf(settings) };
}

/** Runs the submissions through the live agents, against a database of their own. */
async function live(cases: ReturnType<typeof evalCase>[], limitUsd: number, checkerEnabled: boolean, { reader, ...others }: ReturnType<typeof currentAgents>["settings"]) {
  const url = localDatabaseUrl();
  await migrateDatabase(url);
  const db = connect(url, 10);
  const check = new RequestCheck();
  const { client, stop } = await connectCopilot(check);
  const { ask, turn } = copilotAgents(client, check);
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
    const result = await runCases(db, cases, service, {
      limitUsd,
      onCase: ({ id, grade, seconds, costMicros, problem }) =>
        console.log(`${id}: ${grade.facts.right} of ${grade.facts.needed} facts, group ${grade.group.right ? "right" : "WRONG"}, rules ${grade.rules.right ? "right" : "WRONG"}, ${seconds} s, about $${(costMicros / 1e6).toFixed(3)}${problem ? `, ${problem}` : ""}`),
    });
    if (check.differences.length) throw new Error(`This didn't test the product, so nothing was saved. ${[...new Set(check.differences)].join(" ")}`);
    return result;
  } finally {
    await stop();
    await (await webQueue()).stop();
    await db.$client.end();
  }
}

/** Runs one practice submission to see that everything connects. */
async function tryOne(): Promise<void> {
  const one = loadCases("practice").find(({ id }) => id === name);
  if (!one) throw new Error("Name a practice submission, such as practice-01-tillerman.");
  const { cases } = await live([evalCase(one)], RESERVE_USD, true, currentAgents().settings);
  console.log(JSON.stringify(cases[0], null, 2));
}

async function retry(): Promise<void> {
  const limitUsd = limit();
  if (!values.because) throw new Error('Say why the test was cut off, such as --because "The network went down".');
  const cutOff = find();
  const { settings, agentsHash } = currentAgents();
  const refusal = whyNotRetry(cutOff, agentsHash, unsavedFiles());
  if (refusal) throw new Error(refusal);
  const again = cutOff.cases.filter(({ problem }) => problem !== null).map(({ id }) => id);
  const result = await live(loadCases(cutOff.set).filter(({ id }) => again.includes(id)).map(evalCase), limitUsd, cutOff.checker, settings);
  if (result.status === "stopped") throw new Error("That limit doesn't cover every submission to retry, so nothing was saved.");
  const finished = withRetried(cutOff, result.cases, values.because, new Date().toISOString());
  save(finished);
  report(finished);
}

async function run(set: SavedRun["set"]): Promise<void> {
  const limitUsd = limit();
  if (!values.change) throw new Error('Say what is different this time, such as --change "Added worked examples".');
  const checker = !values["no-checker"];
  const { settings, agentsHash } = currentAgents();
  const refusal = whyNot({ set, checker, agentsHash, unsaved: unsavedFiles(), saved });
  if (refusal) throw new Error(refusal);

  const commit = git("rev-parse", "HEAD");
  const startedAt = new Date().toISOString();
  // Its two documents disagree about when the building went up, which shows what a label has to record.
  const example = evalCase(loadCases("example").find(({ id }) => id === "example-03-pell")!);
  const result = await live(loadCases(set).map(evalCase), limitUsd, checker, settings);
  const agent = ({ model, effort }: { model: string; effort: string }, promptVersion: string) => ({ model, effort, promptVersion });
  const finished: SavedRun = {
    name: set === "practice" ? `practice-${practiceRounds(saved).length + 1}` : `final-checker-${checker ? "on" : "off"}`,
    set,
    route: "copilot",
    change: values.change,
    ...result,
    commit,
    agentsHash,
    guideVersion: referenceData().guide.version,
    startedAt,
    finishedAt: new Date().toISOString(),
    limitUsd,
    checker,
    agents: {
      reader: agent(settings.reader, READER_PROMPT_VERSION),
      analyst: agent(settings.analyst, ANALYST_PROMPT_VERSION),
      checker: agent(settings.checker, CHECKER_PROMPT_VERSION),
      drafter: agent(settings.drafter, DRAFTER_PROMPT_VERSION),
    },
    dataset: Object.fromEntries(CASE_SETS.map((each) => [each, loadCases(each).length])) as SavedRun["dataset"],
    example: labelled(example.truth, example.places),
  };
  save(finished);
  report(finished);
}

if (command === "practice" || command === "final") await run(command);
else if (command === "try") await tryOne();
else if (command === "retry") await retry();
else if (command === "report") report(find());
else if (command === "review") {
  if (!values.by) throw new Error('Say who reviewed it, such as --by "Name".');
  const found = find();
  const missed = values.missed?.split(",") ?? [];
  const unknown = missed.filter((id) => !found.cases.some((each) => each.id === id));
  if (unknown.length) throw new Error(`Not in this run: ${unknown.join(", ")}.`);
  save({ ...found, review: { by: values.by, missed } });
  console.log(`Saved the review of ${found.name}: ${missed.length} serious concerns missed.`);
} else throw new Error("Use try, practice, final, retry, report or review.");
