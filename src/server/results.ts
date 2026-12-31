import { and, avg, count, eq, isNotNull, min, sql, sum } from "drizzle-orm";
import type { Person } from "@/domain/people";
import { STATUSES } from "@/domain/statuses";
import { workingMinutesBetween } from "@/domain/working-time";
import type { Database } from "@/server/database/client";
import { agentRuns, decisions, decisionTimings, emails, submissions, workspaces } from "@/server/database/schema";
import { requirePermission } from "@/server/permission";

const average = (values: readonly number[]) =>
  values.length ? Math.round(values.reduce((total, each) => total + each, 0) / values.length) : null;

/** How the work is going. Times are for the whole team, never for one person. */
export async function teamResults(db: Database, person: Person) {
  await requirePermission(db, person, "see_results");
  const { workspaceId } = person;
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  const statuses = await db
    .select({ status: submissions.status, files: count() })
    .from(submissions)
    .where(eq(submissions.workspaceId, workspaceId))
    .groupBy(submissions.status);
  const [timing] = await db
    .select({ activeMs: avg(decisionTimings.activeMs) })
    .from(decisionTimings)
    .where(and(eq(decisionTimings.workspaceId, workspaceId), isNotNull(decisionTimings.decisionId)));
  const [decided] = await db
    .select({ total: count(), compared: count(decisions.differsFromAgent), differed: count(sql`case when ${decisions.differsFromAgent} then 1 end`) })
    .from(decisions)
    .where(eq(decisions.workspaceId, workspaceId));
  // The first answer that helps the broker is a question or a decision. "We have everything" isn't one.
  const responses = await db
    .select({ receivedAt: submissions.receivedAt, answeredAt: min(emails.at) })
    .from(submissions)
    .innerJoin(emails, and(eq(emails.workspaceId, submissions.workspaceId), eq(emails.submissionId, submissions.id)))
    .where(and(eq(submissions.workspaceId, workspaceId), eq(emails.status, "sent"), sql`${emails.kind} in ('query', 'decision')`))
    .groupBy(submissions.id);
  const [spent] = await db.select({ costMicros: sum(agentRuns.costMicros) }).from(agentRuns).where(eq(agentRuns.workspaceId, workspaceId));

  return {
    files: Object.fromEntries(STATUSES.map((status) => [status, statuses.find((each) => each.status === status)?.files ?? 0])),
    decisions: decided!.total,
    /** Decisions that can be compared with what the AI recommended. */
    comparedWithAgent: decided!.compared,
    differedFromAgent: decided!.differed,
    decisionMinutes: timing?.activeMs ? Number(timing.activeMs) / 60_000 : null,
    firstResponseMinutes: average(
      responses.map(({ receivedAt, answeredAt }) => workingMinutesBetween(receivedAt, answeredAt!, workspace!.timeZone)),
    ),
    agentCostDollars: Number(spent?.costMicros ?? 0) / 1_000_000,
  };
}
