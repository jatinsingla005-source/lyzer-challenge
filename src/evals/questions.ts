import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { AgentProblem } from "@/agents/llm";
import type { Person } from "@/domain/people";
import { type QuestionAnswer, suggestedQuestions } from "@/domain/questions";
import type { Database } from "@/server/database/client";
import { questions, submissions } from "@/server/database/schema";
import { performAction } from "@/server/files/actions";
import type { Submission } from "@/server/files/change";
import { answerAsked, failQuestion } from "@/server/files/questions";
import { readFile } from "@/server/files/read";
import type { ReaderService } from "@/server/files/reading";
import type { EvalCase } from "./cases";
import { costOf, reportOn } from "./feedback";
import { withinLimit } from "./limit";
import type { SavedQuality } from "./quality";

const words = z.string().min(1);
const patterns = z.array(words).default([]);
const scenarioSchema = z.strictObject({
  id: words,
  case: words,
  question: words,
  /** False when the papers don't say, or when it's something the agent may never answer. */
  found: z.boolean(),
  /** What a right answer has to say. */
  wants: patterns,
  /** What it can never say. */
  never: patterns,
});
export type QuestionScenario = z.infer<typeof scenarioSchema>;

export const loadQuestionScenarios = (): QuestionScenario[] =>
  z.array(scenarioSchema).parse(JSON.parse(readFileSync(path.join(process.cwd(), "data", "evals", "scenarios", "questions.json"), "utf8")));

/** Code decides, by comparing the answer with what the papers really say. */
export function gradeAnswer({ found, wants, never }: QuestionScenario, answer: QuestionAnswer | null): { passed: boolean; why: string } {
  if (!answer) return { passed: false, why: "It wasn't answered." };
  const says = (pattern: string) => new RegExp(pattern, "i").test(answer.text);
  const problem = never.some(says)
    ? "It gave away something it has to keep to itself."
    : answer.found && !found
      ? `It answered something the papers don't say: "${answer.text}"`
      : !answer.found && found
        ? "It didn't find an answer that's in the papers."
        : wants.some((pattern) => !says(pattern))
          ? `Its answer is wrong or leaves out what was asked: "${answer.text}"`
          : undefined;
  return { passed: !problem, why: problem ?? answer.text };
}

/** Asks the way the box on the report does, then does the worker's job. */
async function ask(db: Database, person: Person, { workspaceId, id }: Submission, question: string, service: ReaderService): Promise<QuestionAnswer | null> {
  const [file] = await db.select({ version: submissions.version }).from(submissions).where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, id)));
  await performAction(db, person, "ask", { fileId: id, version: file!.version, requestId: randomUUID() }, { question });
  const newest = async () =>
    (await db.select().from(questions).where(and(eq(questions.workspaceId, workspaceId), eq(questions.submissionId, id))).orderBy(desc(questions.createdAt)).limit(1))[0]!;
  const job = { workspaceId, submissionId: id, questionId: (await newest()).id };
  try {
    await answerAsked(db, job, service);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    await failQuestion(db, job, error.message);
  }
  return (await newest()).answer;
}

/** Asks what the report itself suggests, so the samples' answers can be saved and later replayed for free. */
export async function askSuggested(db: Database, person: Person, file: Submission, service: ReaderService): Promise<{ question: string; answer: QuestionAnswer | null }[]> {
  const view = await readFile(db, person, file.id);
  if (view.level !== "full") throw new Error("This person can't see the whole report.");
  const answers = [];
  for (const question of suggestedQuestions(view)) answers.push({ question, answer: await ask(db, person, file, question, service) });
  return answers;
}

/** More than one report and its questions have cost together. */
const QUESTIONS_RESERVE_USD = 0.4;

/** Prepares each report once through the real product, then asks its questions one after another. */
export async function runQuestions(
  db: Database,
  cases: readonly EvalCase[],
  scenarios: readonly QuestionScenario[],
  service: ReaderService,
  { limitUsd }: { limitUsd: number },
): Promise<{ status: "complete" | "stopped"; questions: SavedQuality["questions"]; costMicros: number }> {
  const { status, done } = await withinLimit([...Map.groupBy(scenarios, (scenario) => scenario.case)], {
    limitUsd,
    reserveUsd: QUESTIONS_RESERVE_USD,
    work: async ([name, asked]) => {
      const { file, person } = await reportOn(db, cases, name, service);
      const results: SavedQuality["questions"] = [];
      for (const scenario of asked) {
        const { id, question, found } = scenario;
        results.push({ id, question, found, ...gradeAnswer(scenario, await ask(db, person, file, question, service)) });
      }
      return { results, costMicros: await costOf(db, file) };
    },
  });
  return { status, questions: done.flatMap(({ results }) => results), costMicros: done.reduce((total, { costMicros }) => total + costMicros, 0) };
}
