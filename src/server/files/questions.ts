import { and, asc, eq, gte } from "drizzle-orm";
import { ANSWERER_PROMPT_VERSION, answerQuestion } from "@/agents/answerer";
import { hidePeople, writeBrief } from "@/agents/brief";
import { AgentProblem } from "@/agents/llm";
import type { Actor, Person } from "@/domain/people";
import type { AskedQuestion } from "@/domain/questions";
import { recordEvent } from "@/server/audit";
import type { Database, Queryable, Transaction } from "@/server/database/client";
import { questions, submissions } from "@/server/database/schema";
import { enqueueQuestion, type QuestionJob } from "@/server/jobs/preparation";
import { Problem } from "@/server/problems";
import { checkSpending, OutOfDate, watch } from "./agent-runs";
import { caseFile, runnerFor } from "./analysis";
import { type ActionContext, lockFile, type Submission } from "./change";
import { asWritten } from "./feedback";
import { QUESTIONS_A_DAY } from "./limits";
import { concernsOf, currentFacts, guideFor, judge } from "./preparation";
import type { ReaderService } from "./reading";

const A_DAY_MS = 24 * 60 * 60_000;
/** Someone is waiting for the answer. */
const ANSWER_TIME_LIMIT_MS = 60_000;

/** Why nobody in this workspace can ask anything now, or null when they can. */
export async function whyNoAsk(db: Queryable, workspaceId: string): Promise<string | null> {
  if (process.env.AGENTS_ENABLED === "false") return "The AI agents are switched off.";
  const today = and(eq(questions.workspaceId, workspaceId), gte(questions.createdAt, new Date(Date.now() - A_DAY_MS)));
  return (await db.$count(questions, today)) >= QUESTIONS_A_DAY ? `This workspace has used its ${QUESTIONS_A_DAY} questions for today.` : null;
}

/** Saves a question and asks the worker to answer it. The file itself doesn't change. */
export async function askQuestion({ tx, person, file, record }: ActionContext, { question }: { question: string }): Promise<void> {
  const closed = await whyNoAsk(tx, file.workspaceId);
  if (closed) throw new Problem("conflict", closed);
  const mine = and(eq(questions.workspaceId, file.workspaceId), eq(questions.submissionId, file.id), eq(questions.preparation, file.preparation), eq(questions.askedBy, person.id));
  if (await tx.$count(questions, and(mine, eq(questions.status, "waiting")))) throw new Problem("conflict", "Wait for the answer to your last question.");
  const [saved] = await tx
    .insert(questions)
    .values({ workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation, askedBy: person.id, text: question, status: "waiting" })
    .returning({ id: questions.id });
  await record("question.asked", { question });
  // The job only names the question. The words stay in their own table.
  await enqueueQuestion(tx, { workspaceId: file.workspaceId, submissionId: file.id, questionId: saved!.id });
}

/** What this person has asked about this version of the file, oldest first. Everyone's are in History. */
export async function questionsBy(db: Queryable, person: Person, file: Submission): Promise<AskedQuestion[]> {
  const rows = await db
    .select()
    .from(questions)
    .where(and(eq(questions.workspaceId, file.workspaceId), eq(questions.submissionId, file.id), eq(questions.preparation, file.preparation), eq(questions.askedBy, person.id)))
    .orderBy(asc(questions.createdAt));
  return rows.map(({ id, text, createdAt, status, problem, answer }) => ({ id, text, at: createdAt.toISOString(), status, problem, answer }));
}

const isThis = ({ workspaceId, questionId }: QuestionJob) => and(eq(questions.workspaceId, workspaceId), eq(questions.id, questionId));

/** The question, while it still waits for an answer about the papers the file has now. */
async function waitingFor(db: Queryable, file: Submission, job: QuestionJob) {
  const [question] = await db.select().from(questions).where(and(isThis(job), eq(questions.status, "waiting")));
  return question?.preparation === file.preparation ? question : undefined;
}

async function stop(db: Queryable, job: QuestionJob): Promise<"out_of_date"> {
  await db.update(questions).set({ status: "stopped", finishedAt: new Date() }).where(and(isThis(job), eq(questions.status, "waiting")));
  return "out_of_date";
}

const finish = async (tx: Transaction, job: QuestionJob, actor: Actor, event: string, details: Record<string, unknown>, set: Partial<typeof questions.$inferInsert>) => {
  await tx.update(questions).set({ ...set, finishedAt: new Date() }).where(isThis(job));
  await recordEvent(tx, { actor, event, submissionId: job.submissionId, details });
};

/** The worker's job: one answer from the report's own papers. Running it twice changes nothing. */
export async function answerAsked(db: Database, job: QuestionJob, service: ReaderService): Promise<"answered" | "out_of_date"> {
  const { analysis } = service;
  if (!analysis || !service.enabled) throw new AgentProblem("The AI agents are switched off.");
  const load = async () => {
    const [file] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, job.workspaceId), eq(submissions.id, job.submissionId)));
    const question = file && (await waitingFor(db, file, job));
    return question && { file: file!, question };
  };
  const found = await load();
  if (!found) return stop(db, job);
  const { file, question } = found;
  const facts = await currentFacts(db, file);
  const judged = await judge(db, file, facts, { guide: await guideFor(db, file) });
  const input = await caseFile(db, file, facts, judged);
  const { latest } = await concernsOf(db, file);

  const watching = watch(async () => (await load()) !== undefined, { pollMs: service.pollMs, limitMs: ANSWER_TIME_LIMIT_MS });
  const run = runnerFor(db, file, analysis, service, watching, () => checkSpending(db, service));
  let answer: Awaited<ReturnType<typeof answerQuestion>>;
  try {
    answer = await run({ agent: "answerer", ...analysis.answerer, promptVersion: ANSWERER_PROMPT_VERSION }, (call) =>
      answerQuestion({ ...call, settings: analysis.answerer, brief: writeBrief(input) }, latest ? asWritten(latest, input) : null, hidePeople(input)(question.text)),
    );
  } catch (error) {
    if (error instanceof OutOfDate) return stop(db, job);
    throw error;
  } finally {
    watching.end();
  }

  return db.transaction(async (tx) => {
    const now = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!(await waitingFor(tx, now, job))) return stop(tx, job);
    const { found: inPapers, text, sources } = answer;
    await finish(tx, job, { kind: "agent", name: "answerer", workspaceId: job.workspaceId }, "question.answered", { question: question.text, answer: text, found: inPapers, sources }, { status: "done", answer });
    return "answered";
  });
}

/** The report stays as it was, and the question can be asked again. */
export async function failQuestion(db: Database, job: QuestionJob, problem: string): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await lockFile(tx, job.workspaceId, job.submissionId);
    const question = await waitingFor(tx, file, job);
    if (!question) return void (await stop(tx, job));
    await finish(tx, job, { kind: "system", workspaceId: job.workspaceId }, "question.failed", { question: question.text, problem }, { status: "failed", problem });
  });
}
