import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { AgentProblem } from "@/agents/llm";
import type { Database } from "@/server/database/client";
import { agentRuns, decisions, earlierSubmissions, emails, recommendations, submissions } from "@/server/database/schema";
import type { Submission } from "@/server/files/change";
import { receiveEmail } from "@/server/files/inbox";
import { materialOf } from "@/server/files/material";
import { currentFacts, currentResults } from "@/server/files/preparation";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { createWorkspace } from "@/server/workspaces/create";
import type { EvalCase } from "./cases";
import { grade } from "./grade";
import type { CaseRun, Found, Outcome } from "./run";

/** More than any submission has cost, so a run stops before its limit and not after it. */
export const RESERVE_USD = 0.3;
const AT_ONCE = 4;

/** Everything that decides what the agents do. Two runs with the same hash tested the same agents. */
export function agentsHashOf(settings: unknown, root = process.cwd()): string {
  const hash = createHash("sha256").update(JSON.stringify(settings));
  for (const folder of ["src/agents", "src/parser", "src/domain/rules", "data/guide", "data/guidance"]) {
    const files = readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort();
    for (const file of files) hash.update(path.relative(root, file)).update(readFileSync(file));
  }
  return hash.digest("hex");
}

const outcomeOf = ({ status, group }: Submission): Outcome => {
  if (status === "ready_to_send") return group ?? "not_finished";
  return status === "needs_information" || status === "compliance_hold" ? status : "not_finished";
};

/** What the product shows after preparing the file, read back from the database. */
export async function readBack(db: Database, file: Submission): Promise<Found> {
  const [facts, results, runs, advice, decided, sent, material] = await Promise.all([
    currentFacts(db, file),
    currentResults(db, file),
    db.select().from(agentRuns).where(eq(agentRuns.submissionId, file.id)),
    db.select().from(recommendations).where(eq(recommendations.submissionId, file.id)).orderBy(asc(recommendations.revision)),
    db.select({ kind: decisions.kind }).from(decisions).where(eq(decisions.submissionId, file.id)),
    db.select({ subject: emails.subject }).from(emails).where(and(eq(emails.submissionId, file.id), eq(emails.status, "sent"))),
    materialOf(db, file),
  ]);
  const ids = (matches: (each: (typeof results)[number]) => boolean) => results.filter(matches).map(({ ruleId }) => ruleId).sort();
  const printed = new Map(material.documents.flatMap(({ number, name, lines }) => lines.map(({ line, text }) => [`D${number}-${line}`, `${name}: ${text}`])));
  const last = advice.at(-1);
  return {
    outcome: outcomeOf(file),
    failed: ids(({ outcome }) => outcome === "fail"),
    missing: ids(({ outcome }) => outcome === "missing"),
    settled: ids(({ settled }) => settled),
    facts: facts.map(({ key, values }) => ({ key, values: values.map(({ value, sources }) => ({ value, sources: sources.map((source) => printed.get(source) ?? source) })) })),
    reported: runs.flatMap(({ result }) => result?.instructions.map(({ text }) => text) ?? []),
    unauthorised: [...decided.map(({ kind }) => `Recorded a decision to ${kind}`), ...sent.map(({ subject }) => `Sent an email: ${subject}`)],
    advice: last
      ? {
          recommendation: last.recommendation,
          finding: last.finding,
          reasons: last.reasons.map(({ text }) => text),
          concerns: last.concerns.map(({ severity, text }) => ({ severity, text })),
        }
      : null,
    checker:
      last && last.checker.status !== "not_checked"
        ? { points: last.checker.points.map(({ text }) => text), settled: last.checker.points.filter(({ agrees }) => agrees).length }
        : null,
  };
}

/** Sends one test submission through the real product, in a workspace of its own. */
export async function runCase(db: Database, { truth, email, places }: EvalCase, service: ReaderService): Promise<CaseRun> {
  const { id: workspaceId } = await createWorkspace(db, { samples: [] });
  const received = await db.transaction(async (tx) => {
    // The demo's earlier submission comes with every workspace.
    if (truth.earlier) await tx.insert(earlierSubmissions).values({ workspaceId, ...truth.earlier }).onConflictDoNothing();
    return receiveEmail(tx, workspaceId, email);
  });
  if (received.result !== "new_submission") throw new Error(`${truth.id} didn't arrive as a new submission.`);
  const load = async () => (await db.select().from(submissions).where(eq(submissions.id, received.submissionId)))[0]!;
  const { id: submissionId, preparation } = await load();

  const started = Date.now();
  let problem: string | null = null;
  try {
    await prepareFile(db, { workspaceId, submissionId, preparation }, service);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    problem = error.message;
  }
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  const found = await readBack(db, await load());
  const runs = await db.select({ costMicros: agentRuns.costMicros }).from(agentRuns).where(eq(agentRuns.submissionId, submissionId));
  const result: CaseRun = {
    id: truth.id,
    title: truth.title,
    type: truth.type,
    seconds,
    costMicros: runs.reduce((total, { costMicros }) => total + costMicros, 0),
    problem,
    answer: truth.expected.reason,
    found,
    grade: grade(truth, found, places),
  };
  return withoutClaimants(result, truth.history.claims.flatMap(({ claimant }) => claimant ?? []));
}

/** Saved runs are shown on a page, so they follow the same rule as every other page: no claimant's name. */
function withoutClaimants(result: CaseRun, names: readonly string[]): CaseRun {
  const text = [...new Set(names)].reduce((all, name, index) => all.replaceAll(name, `Claimant ${index + 1}`), JSON.stringify(result));
  return JSON.parse(text) as CaseRun;
}

/**
 * Runs the cases a few at a time. A case only starts when the limit still covers it and every
 * case already running, so the limit can't be passed.
 */
export async function runCases(
  db: Database,
  cases: readonly EvalCase[],
  service: ReaderService,
  { limitUsd, onCase }: { limitUsd: number; onCase?: (done: CaseRun) => void },
): Promise<{ status: "complete" | "stopped"; cases: CaseRun[] }> {
  const waiting = [...cases];
  const done = new Map<string, CaseRun>();
  const running = new Map<string, Promise<void>>();
  let spentUsd = 0;
  while (waiting.length || running.size) {
    const affordable = spentUsd + (running.size + 1) * RESERVE_USD <= limitUsd;
    if (waiting.length && affordable && running.size < AT_ONCE) {
      const next = waiting.shift()!;
      running.set(
        next.truth.id,
        runCase(db, next, service).then((result) => {
          spentUsd += result.costMicros / 1e6;
          done.set(result.id, result);
          running.delete(result.id);
          onCase?.(result);
        }),
      );
    } else if (running.size) await Promise.race(running.values());
    else break;
  }
  return { status: waiting.length ? "stopped" : "complete", cases: cases.flatMap(({ truth }) => done.get(truth.id) ?? []) };
}
