import { and, desc, eq } from "drizzle-orm";
import { type Advice, analyse, ANALYST_PROMPT_VERSION, reportedInstructions, revise } from "@/agents/analyst";
import { type CaseFile, writeBrief } from "@/agents/brief";
import { answered, CHECKER_PROMPT_VERSION, doubleCheck, pointsOf } from "@/agents/checker";
import { DRAFTER_PROMPT_VERSION, writeLetter } from "@/agents/drafter";
import { AgentProblem, type TakeTurn } from "@/agents/llm";
import type { AgentSettings, RunLog } from "@/agents/loop";
import { type RecordedTurn, withRecorded } from "@/agents/recorded";
import type { Group } from "@/domain/grouping";
import { missingDetails } from "@/domain/missing-details";
import type { Recommendation } from "@/domain/views";
import { recordEvent } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { agentRuns, guidanceVersions, recommendations, submissions } from "@/server/database/schema";
import type { PreparationJob } from "@/server/jobs/preparation";
import { referenceData } from "@/server/workspaces/reference-data";
import { checkAnalysisLimits, OutOfDate, recordRun, type RunStart, type Spending, watch, type Watch } from "./agent-runs";
import { lockFile, type Submission } from "./change";
import { queryItems, type SavedLetter } from "./correspondence";
import { materialOf } from "./material";
import { applyRules, currentFacts, finishPreparation, guideFor, isCurrent, judge, type Judged, pastCasesFor } from "./preparation";

export interface AnalysisService {
  turn: TakeTurn;
  analyst: AgentSettings;
  checker: AgentSettings;
  drafter: AgentSettings;
  answerer: AgentSettings;
  /** Off, a file carries on and says it isn't double-checked. */
  checkerEnabled: boolean;
  recorded?: ReadonlyMap<string, RecordedTurn>;
}

/** All the agents together, for one round of one file. */
export const TIME_LIMIT_MS = 270_000;
export const CHECKER_TIME_LIMIT_MS = 120_000;

export async function caseFile(db: Database, file: Submission, facts: CaseFile["facts"], { results, context }: Judged): Promise<CaseFile> {
  const [reading] = await db
    .select({ result: agentRuns.result })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.workspaceId, file.workspaceId),
        eq(agentRuns.submissionId, file.id),
        eq(agentRuns.agent, "reader"),
        eq(agentRuns.status, "finished"),
      ),
    )
    .orderBy(desc(agentRuns.startedAt))
    .limit(1);
  const [guidance] = await db
    .select({ content: guidanceVersions.content })
    .from(guidanceVersions)
    .where(and(eq(guidanceVersions.workspaceId, file.workspaceId), eq(guidanceVersions.id, file.guidanceVersionId!)));
  return {
    facts,
    results,
    rules: context,
    material: await materialOf(db, file),
    unclear: reading?.result?.unclear ?? [],
    instructions: reading?.result?.instructions ?? [],
    guidance: guidance!.content,
    pastCases: await pastCasesFor(db, file.workspaceId),
    missing: missingDetails(facts, referenceData().reportDetails),
  };
}

type Saved = Omit<Recommendation, "id" | "acknowledged">;

export function toSave({ finding, recommendation, condition, reasons, strengths, concerns, claimsPattern, disaster }: Advice, input: CaseFile, checker: Saved["checker"]): Saved {
  return {
    finding,
    recommendation,
    condition,
    reasons,
    strengths,
    claimsPattern,
    disaster,
    concerns: [...reportedInstructions(input), ...concerns].map((concern, index) => ({ id: `C${index + 1}`, ...concern })),
    checker,
  };
}

/** Runs one agent, with its replies recorded or live, and its limits and record in one place. */
type Runner = <T>(start: RunStart, work: (call: { turn: TakeTurn; log: RunLog; signal: AbortSignal }) => Promise<T>, limitMs?: number) => Promise<T>;

export function runnerFor(
  db: Database,
  file: Submission,
  { turn, recorded = new Map() }: AnalysisService,
  spending: Spending,
  watching: Watch,
  /** Checked before anything is spent. */
  allowed = () => checkAnalysisLimits(db, file, spending),
): Runner {
  return (start, work, limitMs) => {
    const replies = withRecorded(turn, recorded, allowed);
    return recordRun(db, file, start, watching, {
      work: (log, signal) => work({ turn: replies.turn, log, signal }),
      ...(limitMs ? { signal: AbortSignal.any([watching.signal, AbortSignal.timeout(limitMs)]) } : {}),
      recordedAt: replies.recordedAt,
    });
  };
}

/** An agent that isn't essential can fail without stopping the file. Anything else still does. */
export async function unlessItFails<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof AgentProblem) return undefined;
    throw error;
  }
}

/**
 * The Analyst writes a recommendation, the Checker tests it, and the Analyst gets one chance to
 * answer. Whatever they still disagree about is kept and shown.
 */
async function recommend(run: Runner, { analyst, checker, checkerEnabled }: AnalysisService, input: CaseFile, group: Group): Promise<Saved[]> {
  const brief = writeBrief(input);
  const asAnalyst = { agent: "analyst", ...analyst, promptVersion: ANALYST_PROMPT_VERSION } as const;
  const { advice, messages } = await run(asAnalyst, (call) => analyse({ ...call, settings: analyst, brief }, group));

  const check = checkerEnabled
    ? await unlessItFails(
        run(
          { agent: "checker", ...checker, promptVersion: CHECKER_PROMPT_VERSION },
          (call) => doubleCheck({ ...call, settings: checker, brief }, advice),
          CHECKER_TIME_LIMIT_MS,
        ),
      )
    : undefined;
  if (!check) return [toSave(advice, input, { status: "not_checked", points: [] })];
  const points = pointsOf(check, advice);
  if (!points.length) return [toSave(advice, input, { status: "agreed", points: [] })];

  const revision = await unlessItFails(
    run(asAnalyst, async (call) => {
      const answer = await revise({ ...call, settings: analyst, brief }, group, messages, points.map(({ text }) => text));
      for (const { did, why } of answer.answers) call.log.steps.push({ title: did === "changed" ? "Changed the recommendation" : "Kept its view", details: { why } });
      return answer;
    }),
  );
  const after = answered(points, advice, revision);
  return [
    toSave(advice, input, { status: "disagreed", points: answered(points, advice) }),
    toSave(revision ?? advice, input, { status: after.every(({ agrees }) => agrees) ? "agreed" : "disagreed", points: after }),
  ];
}

const outcomes = (results: Judged["results"]) =>
  results
    .map(({ ruleId, outcome }) => `${ruleId} ${outcome}`)
    .sort()
    .join();

/**
 * Everything after the facts are known. The rules decide what happens next: a complete file gets a
 * recommendation, a file with gaps gets an email to the broker, and a sanctions match gets neither.
 */
export async function conclude(
  db: Database,
  job: PreparationJob,
  service: Spending & { analysis?: AnalysisService; pollMs?: number },
): Promise<"prepared" | "out_of_date"> {
  const { analysis } = service;
  if (!analysis || !service.enabled) return applyRules(db, job);
  const load = async () => {
    const [found] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, job.workspaceId), eq(submissions.id, job.submissionId)));
    return found && isCurrent(found, job) ? found : undefined;
  };
  const file = await load();
  if (!file) return "out_of_date";
  const facts = await currentFacts(db, file);
  const guide = await guideFor(db, file);
  const judged = await judge(db, file, facts, { guide });
  const { group, next } = judged.assessment;
  if (next === "compliance_hold") return applyRules(db, job);

  const input = await caseFile(db, file, facts, judged);
  const watching = watch(async () => (await load()) !== undefined, { pollMs: service.pollMs, limitMs: TIME_LIMIT_MS });
  const run = runnerFor(db, file, analysis, service, watching);
  let saved: Saved[] = [];
  let letter: SavedLetter | undefined;
  try {
    if (next === "ready") saved = await recommend(run, analysis, input, group);
    else {
      const task = await queryItems(db, file, facts, judged.results, judged.assessment, guide.rules.C05.values.historyYears);
      const draft = task.items.length
        ? await unlessItFails(
            run({ agent: "drafter", ...analysis.drafter, promptVersion: DRAFTER_PROMPT_VERSION }, (call) =>
              writeLetter({ ...call, settings: analysis.drafter, brief: writeBrief(input) }, task),
            ),
          )
        : undefined;
      if (draft) letter = { items: task.items, draft };
    }
  } catch (error) {
    if (error instanceof OutOfDate) return "out_of_date";
    throw error;
  } finally {
    watching.end();
  }

  return db.transaction(async (tx) => {
    const latest = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!isCurrent(latest, job)) return "out_of_date";
    const now = await judge(tx, latest, facts, { guide });
    // Another file from the same business can arrive meanwhile. The advice has to match the rules it's shown with.
    if (outcomes(now.results) !== outcomes(judged.results)) throw new Error("The rule results changed while the agents were working.");
    if (saved.length) {
      await tx.insert(recommendations).values(
        saved.map((each, index) => ({
          ...each,
          workspaceId: latest.workspaceId,
          submissionId: latest.id,
          preparation: latest.preparation,
          revision: index + 1,
        })),
      );
      // The record has to show what the person was told, even if the file is prepared again later.
      await recordEvent(tx, {
        actor: { kind: "agent", name: "analyst", workspaceId: latest.workspaceId },
        event: "recommendation.written",
        submissionId: latest.id,
        details: { preparation: latest.preparation, ...saved.at(-1) },
      });
    }
    const highConcern = saved.at(-1)?.concerns.some(({ severity }) => severity === "high") ?? false;
    await finishPreparation(tx, latest, { highConcern, ...(letter ? { letter } : {}) });
    return "prepared";
  });
}
