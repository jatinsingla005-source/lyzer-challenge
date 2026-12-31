import { and, eq, gt, gte, isNull, or, sql } from "drizzle-orm";
import { AgentProblem, costMicros, type Usage } from "@/agents/llm";
import { type AgentSettings, newLog, type RunLog, type Step } from "@/agents/loop";
import type { AgentName } from "@/domain/people";
import type { Database, Queryable } from "@/server/database/client";
import { agentRuns, agentSteps } from "@/server/database/schema";
import type { Submission } from "./change";
import { LIVE_RUNS_A_DAY } from "./limits";

const A_DAY_MS = 24 * 60 * 60_000;
const lastDay = () => gte(agentRuns.startedAt, new Date(Date.now() - A_DAY_MS));

export interface Spending {
  enabled: boolean;
  /** The most the whole product may spend on models in a day. */
  dailyLimitUsd: number;
}

export async function checkSpending(db: Queryable, { enabled, dailyLimitUsd }: Spending): Promise<void> {
  if (!enabled) throw new AgentProblem("The AI agents are switched off.");
  const [spent] = await db.select({ total: sql<string>`coalesce(sum(${agentRuns.costMicros}), 0)` }).from(agentRuns).where(lastDay());
  if (Number(spent!.total) >= dailyLimitUsd * 1_000_000) {
    throw new AgentProblem("The AI agents have reached today's spending limit.");
  }
}

const used = (what: string) => new AgentProblem(`This workspace has used its ${LIVE_RUNS_A_DAY} live AI ${what} for today.`);

/** Stops a reading before it starts when it would go over a limit. */
export async function checkReaderLimits(db: Database, file: Submission, spending: Spending): Promise<void> {
  await checkSpending(db, spending);
  const live = and(lastDay(), eq(agentRuns.workspaceId, file.workspaceId), eq(agentRuns.agent, "reader"), isNull(agentRuns.recordedAt));
  if ((await db.$count(agentRuns, live)) >= LIVE_RUNS_A_DAY) throw used("runs");
}

/** The same limit for the other agents. One round of one file counts once, however many agents work on it. */
export async function checkAnalysisLimits(db: Database, file: Submission, spending: Spending): Promise<void> {
  await checkSpending(db, spending);
  const rounds = await db
    .selectDistinct({ submissionId: agentRuns.submissionId, preparation: agentRuns.preparation })
    .from(agentRuns)
    .where(
      and(
        lastDay(),
        eq(agentRuns.workspaceId, file.workspaceId),
        or(eq(agentRuns.agent, "analyst"), eq(agentRuns.agent, "drafter")),
        isNull(agentRuns.recordedAt),
        // A run that was refused before it started never used anything.
        or(gt(agentRuns.costMicros, 0), eq(agentRuns.status, "running")),
      ),
    );
  const others = rounds.filter(({ submissionId, preparation }) => submissionId !== file.id || preparation !== file.preparation);
  if (others.length >= LIVE_RUNS_A_DAY) throw used("recommendations");
}

/** A worker that was cut off leaves its run open. */
export const closeLeftovers = (db: Database, file: Submission) =>
  db
    .update(agentRuns)
    .set({ status: "failed", problem: "The worker stopped before it finished.", finishedAt: new Date() })
    .where(and(eq(agentRuns.workspaceId, file.workspaceId), eq(agentRuns.submissionId, file.id), eq(agentRuns.status, "running")));

export interface RunStart extends AgentSettings {
  agent: AgentName;
  promptVersion: string;
  inputHash?: string;
  recordedAt?: Date | null;
}
export type Run = Pick<typeof agentRuns.$inferSelect, "id" | "workspaceId" | "model">;

export async function startRun(db: Database, file: Submission, { agent, model, effort, promptVersion, inputHash, recordedAt }: RunStart): Promise<Run> {
  const [run] = await db
    .insert(agentRuns)
    .values({
      workspaceId: file.workspaceId,
      submissionId: file.id,
      preparation: file.preparation,
      agent,
      model,
      effort,
      promptVersion,
      status: "running",
      inputHash: inputHash ?? null,
      recordedAt: recordedAt ?? null,
    })
    .returning();
  return run!;
}

interface RunEnd {
  status: "finished" | "failed" | "stopped";
  usage?: Usage | undefined;
  problem?: string;
  result?: typeof agentRuns.$inferInsert.result;
  recordedAt?: Date | null;
  steps?: readonly Step[];
}

/** Closes a run and saves what it did, whether or not it worked. */
export async function finishRun(tx: Queryable, { id, workspaceId, model }: Run, { status, usage, problem, result, recordedAt, steps = [] }: RunEnd): Promise<void> {
  if (steps.length) {
    await tx.insert(agentSteps).values(
      steps.map(({ title, tool, gate, details, durationMs }, position) => ({
        workspaceId,
        runId: id,
        position,
        title,
        tool: tool ?? null,
        gate: gate ?? null,
        details: details ?? null,
        durationMs: Math.round(durationMs ?? 0),
      })),
    );
  }
  await tx
    .update(agentRuns)
    .set({
      status,
      finishedAt: new Date(),
      ...(usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costMicros: costMicros(model, usage) } : {}),
      ...(problem ? { problem } : {}),
      ...(result ? { result } : {}),
      ...(recordedAt === undefined ? {} : { recordedAt }),
    })
    .where(and(eq(agentRuns.workspaceId, workspaceId), eq(agentRuns.id, id)));
}

/** Something newer arrived, so this round's work is thrown away. */
export class OutOfDate extends Error {}

export interface Watch {
  signal: AbortSignal;
  outOfDate: () => boolean;
  end: () => void;
}

/** Stops an agent when the file moves on, or when it takes too long. */
export function watch(stillCurrent: () => Promise<boolean>, { pollMs = 2_000, limitMs }: { pollMs?: number | undefined; limitMs: number }): Watch {
  const stopper = new AbortController();
  let outOfDate = false;
  const poll = setInterval(() => {
    stillCurrent().then(
      (current) => {
        if (current) return;
        outOfDate = true;
        stopper.abort();
      },
      () => console.error("The worker couldn't check whether a file had changed."),
    );
  }, pollMs);
  const limit = setTimeout(() => stopper.abort(), limitMs);
  return {
    signal: stopper.signal,
    outOfDate: () => outOfDate,
    end: () => {
      clearInterval(poll);
      clearTimeout(limit);
    },
  };
}

/** Why a run ended badly: what to save about it, and what to throw. */
export function endingOf(error: unknown, { outOfDate }: Watch, signal: AbortSignal) {
  if (outOfDate()) return { status: "stopped", problem: "Something newer arrived.", error: new OutOfDate() } as const;
  const usage = error instanceof AgentProblem ? error.usage : undefined;
  const cause = signal.aborted ? new AgentProblem("The AI took too long, so we stopped it.", usage) : error;
  return { status: "failed", problem: cause instanceof AgentProblem ? cause.message : "The AI service couldn't be reached.", usage, error: cause } as const;
}

/** Runs one agent and keeps a record of everything it did, even if it fails. */
export async function recordRun<T>(
  db: Database,
  file: Submission,
  start: RunStart,
  watching: Watch,
  { work, signal = watching.signal, recordedAt }: { work: (log: RunLog, signal: AbortSignal) => Promise<T>; signal?: AbortSignal; recordedAt: () => Date | null },
): Promise<T> {
  const run = await startRun(db, file, start);
  const log = newLog();
  const save = (end: Omit<RunEnd, "usage" | "steps">) =>
    db.transaction((tx) => finishRun(tx, run, { ...end, usage: log.usage, steps: log.steps, recordedAt: recordedAt() }));
  try {
    const output = await work(log, signal);
    await save({ status: "finished" });
    return output;
  } catch (error) {
    const { status, problem, error: cause } = endingOf(error, watching, signal);
    log.steps.push({ title: `Stopped early. ${problem}` });
    await save({ status, problem });
    throw cause;
  }
}
