import { and, asc, count, desc, eq, gte } from "drizzle-orm";
import { type Advice, reportedInstructions } from "@/agents/analyst";
import { type CaseFile, hidePeople, writeBrief } from "@/agents/brief";
import { CHECKER_PROMPT_VERSION, doubleCheck, pointsOf } from "@/agents/checker";
import { FEEDBACK_PROMPT_VERSION, reviseFromFeedback, type Update } from "@/agents/feedback";
import { AgentProblem } from "@/agents/llm";
import { CHANGES_A_REPORT, type ReportChange } from "@/domain/feedback";
import type { Recommendation } from "@/domain/views";
import type { Database, Queryable, Transaction } from "@/server/database/client";
import { changeRequests, recommendations, submissions, users } from "@/server/database/schema";
import { enqueueUpdate, type UpdateJob } from "@/server/jobs/preparation";
import { Problem } from "@/server/problems";
import { OutOfDate, watch } from "./agent-runs";
import { type AnalysisService, caseFile, CHECKER_TIME_LIMIT_MS, runnerFor, TIME_LIMIT_MS, toSave, unlessItFails } from "./analysis";
import { type ActionContext, applyChange, lockFile, type Submission } from "./change";
import { CHANGES_A_DAY } from "./limits";
import { concernsOf, currentFacts, guideFor, judge } from "./preparation";
import type { ReaderService } from "./reading";

const A_DAY_MS = 24 * 60 * 60_000;

/** The assistant's request. The report itself stays as it is until the agents have a new version. */
export async function requestChange({ tx, person, file, apply }: ActionContext, { feedback }: { feedback: string }): Promise<void> {
  const { latest } = await concernsOf(tx, file);
  if (!latest) throw new Problem("conflict", "The agents haven't written a report for this file.");
  const here = and(eq(changeRequests.workspaceId, file.workspaceId), eq(changeRequests.submissionId, file.id), eq(changeRequests.preparation, file.preparation));
  if ((await tx.$count(changeRequests, here)) >= CHANGES_A_REPORT) {
    throw new Problem("conflict", `You've asked for ${CHANGES_A_REPORT} changes to this report, which is the most.`);
  }
  const [today] = await tx
    .select({ asked: count() })
    .from(changeRequests)
    .where(and(eq(changeRequests.workspaceId, file.workspaceId), gte(changeRequests.createdAt, new Date(Date.now() - A_DAY_MS))));
  if (today!.asked >= CHANGES_A_DAY) throw new Problem("conflict", `This workspace has used its ${CHANGES_A_DAY} report changes for today.`);

  const [saved] = await tx
    .insert(changeRequests)
    .values({ workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation, requestedBy: person.id, text: feedback, status: "waiting" })
    .returning({ id: changeRequests.id });
  await apply({ event: "report.change_requested", set: { updatingSince: new Date() }, details: { feedback } });
  // The job only names the request. What she wrote stays in its own table.
  await enqueueUpdate(tx, { workspaceId: file.workspaceId, submissionId: file.id, changeRequestId: saved!.id });
}

/** Every change asked for in this round, oldest first. */
export async function changesTo(db: Queryable, file: Submission): Promise<ReportChange[]> {
  const rows = await db
    .select({ change: changeRequests, by: users.name })
    .from(changeRequests)
    .innerJoin(users, and(eq(users.workspaceId, changeRequests.workspaceId), eq(users.id, changeRequests.requestedBy)))
    .where(and(eq(changeRequests.workspaceId, file.workspaceId), eq(changeRequests.submissionId, file.id), eq(changeRequests.preparation, file.preparation)))
    .orderBy(asc(changeRequests.createdAt));
  return rows.map(({ change: { id, text, createdAt, status, problem, answers, recommendationId }, by }) => ({
    id,
    text,
    by,
    at: createdAt.toISOString(),
    status,
    problem,
    answers: answers ?? [],
    recommendationId,
  }));
}

const isThis = ({ workspaceId, changeRequestId }: UpdateJob) => and(eq(changeRequests.workspaceId, workspaceId), eq(changeRequests.id, changeRequestId));

async function waitingFor(db: Queryable, file: Submission, job: UpdateJob) {
  const [request] = await db.select().from(changeRequests).where(and(isThis(job), eq(changeRequests.status, "waiting")));
  const stands = file.status === "ready_to_send" && file.updatingSince !== null && request?.preparation === file.preparation;
  return stands ? request : undefined;
}

/** The file moved on, so nobody needs this update any more. */
async function stop(db: Queryable, job: UpdateJob): Promise<"out_of_date"> {
  await db.update(changeRequests).set({ status: "stopped", finishedAt: new Date() }).where(and(isThis(job), eq(changeRequests.status, "waiting")));
  return "out_of_date";
}

/** The saved report as the agent wrote it, without what code added. */
export function asWritten({ finding, recommendation, condition, reasons, strengths, concerns, claimsPattern, disaster }: Pick<Recommendation, keyof Advice>, input: CaseFile): Advice {
  const added = new Set(reportedInstructions(input).map(({ text }) => text));
  return {
    finding,
    recommendation,
    condition,
    reasons,
    strengths: strengths ?? [],
    concerns: concerns.filter(({ text }) => !added.has(text)).map(({ severity, title, text, sources }) => ({ severity, title: title ?? "", text, sources })),
    claimsPattern,
    disaster,
  };
}

/** The worker's job: a new version of a report after the assistant's feedback. Running it twice changes nothing. */
export async function updateReport(db: Database, job: UpdateJob, service: ReaderService): Promise<"updated" | "out_of_date"> {
  const { analysis } = service;
  if (!analysis || !service.enabled) throw new AgentProblem("The AI agents are switched off.");
  const load = async () => {
    const [file] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, job.workspaceId), eq(submissions.id, job.submissionId)));
    const request = file && (await waitingFor(db, file, job));
    return request && { file: file!, request };
  };
  const found = await load();
  if (!found) return stop(db, job);
  const { file, request } = found;
  const facts = await currentFacts(db, file);
  const guide = await guideFor(db, file);
  const judged = await judge(db, file, facts, { guide });
  const { latest } = await concernsOf(db, file);
  const input = await caseFile(db, file, facts, judged);

  const watching = watch(async () => (await load()) !== undefined, { pollMs: service.pollMs, limitMs: TIME_LIMIT_MS });
  const run = runnerFor(db, file, analysis, service, watching);
  let written: Awaited<ReturnType<typeof writeUpdate>>;
  try {
    written = await writeUpdate(run, analysis, input, { group: judged.assessment.group, current: asWritten(latest!, input), feedback: hidePeople(input)(request.text) });
  } catch (error) {
    if (error instanceof OutOfDate) return stop(db, job);
    throw error;
  } finally {
    watching.end();
  }

  return db.transaction(async (tx) => {
    const now = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!(await waitingFor(tx, now, job))) return stop(tx, job);
    await saveUpdate(tx, now, job, written, async (highConcern) => (await judge(tx, now, facts, { guide, highConcern })).assessment.group);
    return "updated";
  });
}

type Run = ReturnType<typeof runnerFor>;

async function writeUpdate(
  run: Run,
  { analyst, checker, checkerEnabled }: AnalysisService,
  input: CaseFile,
  { group, current, feedback }: { group: Submission["group"] & string; current: Advice; feedback: string },
) {
  const brief = writeBrief(input);
  const update: Update = await run({ agent: "analyst", ...analyst, promptVersion: FEEDBACK_PROMPT_VERSION }, (call) =>
    reviseFromFeedback({ ...call, settings: analyst, brief }, group, current, feedback),
  );
  const check = checkerEnabled
    ? await unlessItFails(
        run({ agent: "checker", ...checker, promptVersion: CHECKER_PROMPT_VERSION }, (call) => doubleCheck({ ...call, settings: checker, brief }, update), CHECKER_TIME_LIMIT_MS),
      )
    : undefined;
  const points = check ? pointsOf(check, update).map(({ text }) => ({ text, agrees: false })) : [];
  const status = !check ? "not_checked" : points.length ? "disagreed" : "agreed";
  return { answers: update.answers, saved: toSave(update, input, { status, points }) };
}

async function saveUpdate(
  tx: Transaction,
  file: Submission,
  job: UpdateJob,
  { answers, saved }: Awaited<ReturnType<typeof writeUpdate>>,
  groupWith: (highConcern: boolean) => Promise<Submission["group"]>,
): Promise<void> {
  const here = { workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation };
  const [last] = await tx
    .select({ revision: recommendations.revision })
    .from(recommendations)
    .where(and(eq(recommendations.workspaceId, here.workspaceId), eq(recommendations.submissionId, here.submissionId), eq(recommendations.preparation, here.preparation)))
    .orderBy(desc(recommendations.revision))
    .limit(1);
  const [version] = await tx
    .insert(recommendations)
    .values({ ...saved, ...here, revision: last!.revision + 1 })
    .returning({ id: recommendations.id });
  await tx.update(changeRequests).set({ status: "done", answers, recommendationId: version!.id, finishedAt: new Date() }).where(isThis(job));
  const group = await groupWith(saved.concerns.some(({ severity }) => severity === "high"));
  await applyChange(tx, { kind: "agent", name: "analyst", workspaceId: file.workspaceId }, file, {
    event: "report.updated",
    set: { updatingSince: null, group },
    details: { preparation: file.preparation, answers, ...saved },
  });
}

/** The report stays as it was, and the assistant can ask again. */
export async function failUpdate(db: Database, job: UpdateJob, problem: string): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!(await waitingFor(tx, file, job))) return;
    await tx.update(changeRequests).set({ status: "failed", problem, finishedAt: new Date() }).where(isThis(job));
    await applyChange(tx, { kind: "system", workspaceId: file.workspaceId }, file, { event: "report.update_failed", set: { updatingSince: null }, details: { problem } });
  });
}
