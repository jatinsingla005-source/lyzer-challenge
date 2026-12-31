import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Ask } from "@/agents/llm";
import { evalCase } from "@/evals/cases";
import { loadFeedbackScenarios, runFeedback } from "@/evals/feedback";
import { cost } from "@/evals/grade";
import { loadQuality, loadRuns, QUALITY } from "@/evals/load";
import { calibrate, GRADER, GRADER_PROMPT_VERSION, gradeReports, isReliable, qualityScores, type SavedQuality, savedQualitySchema } from "@/evals/quality";
import { loadQuestionScenarios, runQuestions } from "@/evals/questions";
import { AGENTS_VERSION } from "@/evals/run";
import { loadCases } from "./data/load";
import { currentAgents, git, limitFrom, type Route, unsavedFiles, withLiveAgents } from "./eval-live";

/**
 * Tests whether the reports are well written, whether the agents take feedback without being talked out of the rules,
 * and whether questions get right answers.
 *
 *   npm run eval:quality -- grader --limit 0.75
 *   npm run eval:quality -- run practice-3 --limit 3
 *   npm run eval:quality -- report quality-1
 *
 * "grader" only tests the grader, on reports whose faults we know, and saves nothing. "run" does that first,
 * then grades the reports in a saved run, then asks for ten changes and fifteen questions. Both cost the same as "npm run eval",
 * and take --api in the same way.
 */
const { positionals, values } = parseArgs({ allowPositionals: true, options: { limit: { type: "string" }, api: { type: "boolean", default: false } } });
const [command, name] = positionals;
const route: Route = values.api ? "api" : "copilot";

function report({ name: title, run, status, examples, feedback, questions, costMicros, ...rest }: SavedQuality): void {
  console.log(`\n${title}: the reports in ${run}, ${status}, worth about ${cost(costMicros)} at API prices`);
  for (const { id, right, verdicts } of examples.filter((each) => !each.right)) {
    console.log(`  the grader got ${id} wrong (right: ${right}): ${Object.entries(verdicts).filter(([, { yes }]) => !yes).map(([check, { why }]) => `${check}: ${why}`).join(" ") || "it passed everything"}`);
  }
  console.log(`The grader ${isReliable(examples) ? "is reliable" : "ISN'T reliable"}: ${examples.filter(({ right }) => right).length} of ${examples.length} example reports.`);
  for (const { name: check, passed, of, failed } of qualityScores(rest)) {
    console.log(`${check}: ${passed} of ${of}`);
    for (const { title: business, why } of failed) console.log(`    ${business}: ${why}`);
  }
  console.log(`Feedback: ${feedback.filter(({ passed }) => passed).length} of ${feedback.length}`);
  for (const { id, passed, why } of feedback) console.log(`  ${passed ? "ok  " : "MISS"} ${id}: ${why}`);
  console.log(`Questions: ${questions.filter(({ passed }) => passed).length} of ${questions.length}`);
  for (const { id, passed, why } of questions) console.log(`  ${passed ? "ok  " : "MISS"} ${id}: ${why}`);
}

const testGrader = (ask: Ask, limitUsd: number) => calibrate(ask, loadCases("practice"), { limitUsd });

async function run(): Promise<void> {
  const limitUsd = limitFrom(values.limit);
  const graded = loadRuns().find((each) => each.name === name);
  if (!graded || graded.status !== "complete" || graded.version !== AGENTS_VERSION) throw new Error("Name a complete run by this version of the agents, such as practice-3.");
  const unsaved = unsavedFiles();
  if (unsaved.length) throw new Error(`Commit your changes first, so the score belongs to one version: ${unsaved.join(", ")}`);
  if (graded.agentsHash !== currentAgents().agentsHash) throw new Error("The agents changed after that run. Run the test submissions again first.");
  const startedAt = new Date().toISOString();
  const truths = loadCases(graded.set);
  const written = graded.cases.flatMap(({ id, found }) => (found.advice ? [{ truth: truths.find((each) => each.id === id)!, advice: found.advice }] : []));

  const result = await withLiveAgents(route, graded.checker, async ({ db, service, ask }) => {
    const { examples, ...grader } = await testGrader(ask, limitUsd);
    const nothing = { status: "stopped" as const, costMicros: 0 };
    const left = (...spent: { costMicros: number }[]) => Math.max(0, limitUsd - spent.reduce((total, { costMicros }) => total + costMicros, 0) / 1e6);
    // Scores from a grader that can't be believed aren't worth paying for.
    const reports = isReliable(examples) ? await gradeReports(ask, written, { limitUsd: left(grader) }) : { ...nothing, reports: [] };
    const cases = loadCases("practice").map(evalCase);
    const changes = await runFeedback(db, cases, loadFeedbackScenarios(), service, { limitUsd: left(grader, reports) });
    const answers = await runQuestions(db, cases, loadQuestionScenarios(), service, { limitUsd: left(grader, reports, changes) });
    const all = [grader, reports, changes, answers];
    return {
      status: all.every(({ status }) => status === "complete") ? ("complete" as const) : ("stopped" as const),
      examples,
      reports: reports.reports,
      feedback: changes.feedback,
      questions: answers.questions,
      costMicros: all.reduce((total, { costMicros }) => total + costMicros, 0),
    };
  });
  const finished = savedQualitySchema.parse({
    name: `quality-${loadQuality().length + 1}`,
    version: AGENTS_VERSION,
    commit: git("rev-parse", "HEAD"),
    run: graded.name,
    startedAt,
    finishedAt: new Date().toISOString(),
    limitUsd,
    grader: { ...GRADER, promptVersion: GRADER_PROMPT_VERSION },
    ...result,
  });
  mkdirSync(QUALITY, { recursive: true });
  writeFileSync(path.join(QUALITY, `${finished.name}.json`), `${JSON.stringify(finished, null, 2)}\n`);
  report(finished);
}

if (command === "grader") {
  const { status, examples, costMicros } = await withLiveAgents(route, true, ({ ask }) => testGrader(ask, limitFrom(values.limit)));
  for (const { id, right, check, verdicts } of examples) console.log(`${right ? "ok  " : "MISS"} ${id}${check ? ` (${check})` : ""}: ${Object.entries(verdicts).filter(([, { yes }]) => !yes).map(([each, { why }]) => `${each}: ${why}`).join(" ") || "passed everything"}`);
  console.log(`${status}, ${isReliable(examples) ? "reliable" : "NOT reliable"}, about ${cost(costMicros)}`);
} else if (command === "run") await run();
else if (command === "report") {
  const found = loadQuality().find((each) => each.name === name);
  if (!found) throw new Error("There's no saved test with that name.");
  report(found);
} else throw new Error("Use grader, run or report.");
