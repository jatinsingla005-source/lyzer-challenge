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
import { withinLimit } from "./limit";
import type { CaseRun, Found, Outcome } from "./run";

/** More than any submission has cost, so a run stops before its limit and not after it. */
export const RESERVE_USD = 0.3;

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
          condition: last.condition?.text ?? null,
          reasons: last.reasons.map(({ text }) => text),
          strengths: last.strengths?.map(({ text }) => text) ?? [],
          concerns: last.concerns.map(({ severity, title, text }) => ({ severity, ...(title ? { title } : {}), text })),
          claimsPattern: last.claimsPattern?.text ?? null,
          disaster: last.disaster?.text ?? null,
        }
      : null,
    checker:
      last && last.checker.status !== "not_checked"
        ? { points: last.checker.points.map(({ text }) => text), settled: last.checker.points.filter(({ agrees }) => agrees).length }
        : null,
  };
}

/** One test submission arriving by email, in a workspace of its own. */
export async function arrive(db: Database, { truth, email }: EvalCase): Promise<Submission> {
  const { id: workspaceId } = await createWorkspace(db, { samples: [] });
  const received = await db.transaction(async (tx) => {
    // The demo's earlier submission comes with every workspace.
    if (truth.earlier) await tx.insert(earlierSubmissions).values({ workspaceId, ...truth.earlier }).onConflictDoNothing();
    return receiveEmail(tx, workspaceId, email);
  });
  if (received.result !== "new_submission") throw new Error(`${truth.id} didn't arrive as a new submission.`);
  return (await db.select().from(submissions).where(eq(submissions.id, received.submissionId)))[0]!;
}

/** Prepares a file as the worker does. */
export async function prepareCase(db: Database, { workspaceId, id: submissionId, preparation }: Submission, service: ReaderService): Promise<{ file: Submission; problem: string | null }> {
  let problem: string | null = null;
  try {
    await prepareFile(db, { workspaceId, submissionId, preparation }, service);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    problem = error.message;
  }
  return { file: (await db.select().from(submissions).where(eq(submissions.id, submissionId)))[0]!, problem };
}

/** Sends one test submission through the real product, and grades what came out. */
export async function runCase(db: Database, one: EvalCase, service: ReaderService): Promise<CaseRun> {
  const { truth, places } = one;
  const arrived = await arrive(db, one);
  const started = Date.now();
  const { file, problem } = await prepareCase(db, arrived, service);
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  const found = await readBack(db, file);
  const runs = await db.select({ costMicros: agentRuns.costMicros }).from(agentRuns).where(eq(agentRuns.submissionId, file.id));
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

/** Runs the cases a few at a time, and stops before the limit. */
export async function runCases(
  db: Database,
  cases: readonly EvalCase[],
  service: ReaderService,
  { limitUsd, onCase }: { limitUsd: number; onCase?: (done: CaseRun) => void },
): Promise<{ status: "complete" | "stopped"; cases: CaseRun[] }> {
  const { status, done } = await withinLimit(cases, {
    limitUsd,
    reserveUsd: RESERVE_USD,
    work: async (one) => {
      const result = await runCase(db, one, service);
      onCase?.(result);
      return result;
    },
  });
  return { status, cases: done };
}
