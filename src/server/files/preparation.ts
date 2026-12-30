import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { type Fact, openFacts } from "@/domain/facts";
import { assess, type Assessment } from "@/domain/grouping";
import type { Guide, RuleId } from "@/domain/guide";
import { type RuleContext, type RuleResult, runRules } from "@/domain/rules";
import { matchedNames } from "@/domain/rules/clearance";
import { sumOf, valueKeys } from "@/domain/rules/shared";
import { deadlineFor, localDate } from "@/domain/working-time";
import type { Database, Queryable, Transaction } from "@/server/database/client";
import {
  brokers,
  earlierSubmissions,
  facts,
  guideVersions,
  pastCases,
  recommendations,
  ruleResults,
  submissions,
  workspaces,
} from "@/server/database/schema";
import type { PreparationJob } from "@/server/jobs/preparation";
import { referenceData } from "@/server/workspaces/reference-data";
import { applyChange, lockFile, type Submission } from "./change";
import { type SavedLetter, saveQueryDraft } from "./correspondence";

const toFact = ({ key, values, accepted }: Pick<typeof facts.$inferSelect, "key" | "values" | "accepted">): Fact =>
  accepted ? { key, values, accepted } : { key, values };

export async function currentFacts(db: Queryable, file: Submission): Promise<Fact[]> {
  const rows = await db
    .select()
    .from(facts)
    .where(
      and(
        eq(facts.workspaceId, file.workspaceId),
        eq(facts.submissionId, file.id),
        eq(facts.preparation, file.preparation),
      ),
    )
    .orderBy(facts.key);
  return rows.map(toFact);
}

export async function currentResults(db: Queryable, file: Submission): Promise<RuleResult[]> {
  const rows = await db
    .select()
    .from(ruleResults)
    .where(
      and(
        eq(ruleResults.workspaceId, file.workspaceId),
        eq(ruleResults.submissionId, file.id),
        eq(ruleResults.preparation, file.preparation),
      ),
    );
  return rows.map(({ ruleId, outcome, settled, factsUsed, problems }) => ({ ruleId, outcome, settled, factsUsed, problems }));
}

/** Everything the rules compare a file with. The same business counts whether it came before or through the product. */
export async function contextFor(db: Queryable, file: Submission, guide: Guide): Promise<RuleContext> {
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, file.workspaceId));
  const timeZone = workspace!.timeZone;
  const earlier = await db.select().from(earlierSubmissions).where(eq(earlierSubmissions.workspaceId, file.workspaceId));
  const known = await db.select().from(brokers).where(eq(brokers.workspaceId, file.workspaceId));
  const others = await db
    .select({ file: submissions, key: facts.key, values: facts.values, accepted: facts.accepted })
    .from(submissions)
    .innerJoin(facts, and(eq(facts.submissionId, submissions.id), eq(facts.preparation, submissions.preparation)))
    .where(and(eq(submissions.workspaceId, file.workspaceId), ne(submissions.id, file.id)));

  const recent = [...Map.groupBy(others, (row) => row.file.id).values()].map((rows) => {
    const other = rows[0]!.file;
    const book = openFacts(rows.map(toFact));
    return {
      reference: other.reference,
      insuredName: book.text("insured.name") ?? other.insuredName,
      addresses: book.locations.flatMap((location) => book.text(`locations.${location}.address`) ?? []),
      brokerFirm: other.brokerFirm,
      receivedOn: localDate(other.receivedAt, timeZone),
    };
  });
  return {
    guide,
    asOf: localDate(file.receivedAt, timeZone),
    brokerFirm: file.brokerFirm,
    registers: { brokers: known, sanctions: referenceData().sanctions, recentSubmissions: [...earlier, ...recent] },
  };
}

export async function guideFor(db: Queryable, file: Submission): Promise<Guide> {
  const [version] = await db
    .select({ content: guideVersions.content })
    .from(guideVersions)
    .where(and(eq(guideVersions.workspaceId, file.workspaceId), eq(guideVersions.id, file.guideVersionId!)));
  return version!.content;
}

export interface Judged {
  results: RuleResult[];
  assessment: Assessment;
  /** Names on the sanctions list that nobody has cleared for this file. */
  matches: string[];
  /** What the rules were run against. */
  context: RuleContext;
}

/** A different match is new information, so clearing one name never clears another. */
export const matchesFor = (file: Submission, current: readonly Fact[]) =>
  matchedNames(openFacts(current), referenceData().sanctions).filter((name) => !file.clearedMatches.includes(name));

export async function judge(
  db: Queryable,
  file: Submission,
  current: readonly Fact[],
  { highConcern = false, guide }: { highConcern?: boolean; guide?: Guide } = {},
): Promise<Judged> {
  const context = await contextFor(db, file, guide ?? (await guideFor(db, file)));
  const results = runRules(current, context);
  const matches = matchesFor(file, current);
  return { results, matches, context, assessment: assess(results, { highConcern, matchCleared: matches.length === 0 }) };
}

/** The agents' latest recommendation for this round, if there is one, and whether it raises a serious concern. */
export async function concernsOf(db: Queryable, file: Submission) {
  const [latest] = await db
    .select()
    .from(recommendations)
    .where(
      and(
        eq(recommendations.workspaceId, file.workspaceId),
        eq(recommendations.submissionId, file.id),
        eq(recommendations.preparation, file.preparation),
      ),
    )
    .orderBy(desc(recommendations.revision))
    .limit(1);
  const high = latest?.concerns.filter(({ severity }) => severity === "high").map(({ id }) => id) ?? [];
  return { latest, high, highConcern: high.length > 0 };
}

const NEXT_MOVE = { compliance_hold: "sanctions_match", ask_broker: "gaps_found", ready: "file_complete" } as const;

/** What the submission itself shows, taken from its facts so the queue and permissions agree with them. */
function summaryOf(current: readonly Fact[], file: Submission, timeZone: string) {
  const book = openFacts(current);
  const answerBy = book.text("broker.answerBy") ?? null;
  return {
    insuredName: book.text("insured.name") ?? String(book.observed("insured.name")[0] ?? file.insuredName),
    coverStart: book.text("cover.start") ?? null,
    totalValue: sumOf(book, book.locations.flatMap(valueKeys)).exact ?? null,
    answerBy,
    deadline: deadlineFor(file.receivedAt, answerBy, timeZone),
  };
}

interface Findings {
  /** The agents raised something serious enough for a person to weigh up. */
  highConcern?: boolean;
  /** The Drafter's wording of the questions to the broker. */
  letter?: SavedLetter;
}

/** Judges the current facts, saves this round's results and returns what the submission itself should show. */
export async function saveResults(tx: Transaction, file: Submission, { highConcern = false, letter }: Findings = {}) {
  const current = await currentFacts(tx, file);
  const guide = await guideFor(tx, file);
  const { results, assessment } = await judge(tx, file, current, { highConcern, guide });
  const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, file.workspaceId));
  await tx.insert(ruleResults).values(
    results.map((result) => ({
      ...result,
      workspaceId: file.workspaceId,
      submissionId: file.id,
      preparation: file.preparation,
      guideVersionId: file.guideVersionId!,
    })),
  );
  await saveQueryDraft(tx, file, current, results, assessment, guide.rules.C05.values.historyYears, letter);
  const failedRules: RuleId[] = results.filter(({ outcome }) => outcome === "fail").map(({ ruleId }) => ruleId);
  return {
    assessment,
    set: { ...summaryOf(current, file, workspace!.timeZone), group: assessment.group, failedRules, preparedAt: new Date() },
    details: { preparation: file.preparation, group: assessment.group, failed: failedRules },
  };
}

/** Decisions that still stand. A reopened one is never used as an example. */
export const pastCasesFor = (db: Queryable, workspaceId: string) =>
  db
    .select()
    .from(pastCases)
    .where(and(eq(pastCases.workspaceId, workspaceId), isNull(pastCases.withdrawnAt)))
    .orderBy(asc(pastCases.label));

/** Saves this round's rule results and moves the file on. */
export async function finishPreparation(tx: Transaction, file: Submission, options: Findings = {}): Promise<Submission> {
  const { assessment, set, details } = await saveResults(tx, file, options);
  return applyChange(tx, { kind: "system", workspaceId: file.workspaceId }, file, {
    event: "file.prepared",
    move: NEXT_MOVE[assessment.next],
    set,
    details,
  });
}

/** True while this job is still the newest round. A withdrawn or changed file makes it out of date. */
export const isCurrent = (file: Submission, job: PreparationJob) =>
  file.status === "preparing" && file.preparation === job.preparation;

/** Judges the facts a file already has, without reading anything. */
export async function applyRules(db: Database, job: PreparationJob): Promise<"prepared" | "out_of_date"> {
  return db.transaction(async (tx) => {
    const file = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!isCurrent(file, job)) return "out_of_date";
    await finishPreparation(tx, file);
    return "prepared";
  });
}

/** Shows the file as failed, so a person can retry it or finish it by hand. */
export async function failPreparation(db: Database, job: PreparationJob, problem: string): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await lockFile(tx, job.workspaceId, job.submissionId);
    if (!isCurrent(file, job)) return;
    await applyChange(
      tx,
      { kind: "system", workspaceId: file.workspaceId },
      file,
      { event: "file.preparation_failed", move: "preparation_failed", details: { preparation: file.preparation, problem } },
    );
  });
}
