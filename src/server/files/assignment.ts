import { and, asc, count, eq, isNull, notExists, notInArray, or } from "drizzle-orm";
import { leastBusy, type Role } from "@/domain/people";
import { FINISHED } from "@/domain/statuses";
import type { Queryable, Transaction } from "@/server/database/client";
import { decisions, emails, submissions, users } from "@/server/database/schema";

/** The roles that hold files, and where each one is kept on the submission. */
export const SLOTS = {
  assistant: "assistantId",
  underwriter: "underwriterId",
  senior_underwriter: "seniorId",
} as const satisfies Partial<Record<Role, keyof typeof submissions.$inferSelect>>;
export type FileRole = keyof typeof SLOTS;
export const isFileRole = (role: Role): role is FileRole => role in SLOTS;

/** Somebody still has something to do. That includes a decided file until the broker has been told. */
export const stillOpen = (db: Queryable) =>
  or(
    notInArray(submissions.status, [...FINISHED]),
    and(
      eq(submissions.status, "decided"),
      notExists(
        db
          .select({ id: emails.id })
          .from(emails)
          .innerJoin(decisions, and(eq(decisions.workspaceId, emails.workspaceId), eq(decisions.id, emails.decisionId)))
          .where(and(eq(decisions.submissionId, submissions.id), isNull(decisions.replacedAt), eq(emails.status, "sent"))),
      ),
    ),
  );

/** Active people in a role with how many unfinished files each has, longest-serving first. */
export async function workload(db: Queryable, workspaceId: string, role: FileRole) {
  return db
    .select({ id: users.id, name: users.name, openFiles: count(submissions.id) })
    .from(users)
    .leftJoin(
      submissions,
      and(
        eq(submissions.workspaceId, users.workspaceId),
        eq(submissions[SLOTS[role]], users.id),
        stillOpen(db),
      ),
    )
    .where(and(eq(users.workspaceId, workspaceId), eq(users.role, role), eq(users.active, true)))
    .groupBy(users.id)
    .orderBy(asc(users.createdAt), asc(users.id));
}

/** A file goes back to the same person when it returns. Otherwise the least busy person gets it. */
export async function assigneeFor(
  tx: Transaction,
  workspaceId: string,
  role: FileRole,
  { current, except }: { current?: string | null; except?: string } = {},
): Promise<string> {
  // Nobody can be deactivated between being chosen and being given the file.
  await tx.select({ id: users.id }).from(users).where(and(eq(users.workspaceId, workspaceId), eq(users.role, role))).for("share");
  const people = (await workload(tx, workspaceId, role)).filter(({ id }) => id !== except);
  const person = people.find(({ id }) => id === current) ?? leastBusy(people);
  if (!person) throw new Error(`Workspace ${workspaceId} has no active ${role}.`);
  return person.id;
}
