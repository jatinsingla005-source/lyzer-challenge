import { and, asc, count, desc, eq, ne, or } from "drizzle-orm";
import { z } from "zod";
import { type Person, type Role, ROLE_NAMES, ROLES } from "@/domain/people";
import { recordEvent } from "@/server/audit";
import type { Database, Transaction } from "@/server/database/client";
import { accessChanges, sessions, submissions, users } from "@/server/database/schema";
import { assigneeFor, isFileRole, SLOTS, stillOpen, workload } from "@/server/files/assignment";
import { applyChange } from "@/server/files/change";
import { requirePermission } from "@/server/permission";
import { Problem } from "@/server/problems";

type User = typeof users.$inferSelect;
export type AccessChange = typeof accessChanges.$inferSelect;

const reason = z.string().trim().min(1, "Give a reason.").max(2_000);

/** Leaves a value out only when a person holds that role, so nobody is ever without a limit by accident. */
export const ACCESS_CHANGE_INPUT = z
  .strictObject({ role: z.enum(ROLES), authorityLimit: z.int().positive().max(1_000_000_000).nullable(), reason })
  .refine(({ role, authorityLimit }) => (role === "underwriter") === (authorityLimit !== null), {
    message: "An underwriter needs an authority limit. Nobody else has one.",
    path: ["authorityLimit"],
  });

const missing = () => new Problem("hidden", "This person doesn't exist in your team.", "hidden");
const inWorkspace = (person: Person, id: string) => and(eq(users.workspaceId, person.workspaceId), eq(users.id, id));

export async function listPeople(db: Database, person: Person) {
  await requirePermission(db, person, "see_people");
  const { workspaceId } = person;
  const everyone = await db.select().from(users).where(eq(users.workspaceId, workspaceId)).orderBy(asc(users.createdAt), asc(users.name));
  const open = new Map<string, number>();
  for (const role of ROLES.filter(isFileRole)) {
    for (const { id, openFiles } of await workload(db, workspaceId, role)) open.set(id, openFiles);
  }
  const nameOf = new Map(everyone.map(({ id, name }) => [id, name]));
  const changes = await db.select().from(accessChanges).where(eq(accessChanges.workspaceId, workspaceId)).orderBy(desc(accessChanges.createdAt));
  return {
    people: everyone.map(({ id, name, role, authorityLimit, active }) => ({
      id,
      name,
      role,
      roleName: ROLE_NAMES[role],
      authorityLimit,
      active,
      openFiles: open.get(id) ?? null,
    })),
    changes: changes.map((change) => ({
      id: change.id,
      person: nameOf.get(change.personId)!,
      role: change.role,
      roleName: ROLE_NAMES[change.role],
      authorityLimit: change.authorityLimit,
      reason: change.reason,
      status: change.status,
      requestedBy: nameOf.get(change.requestedBy)!,
      resolvedBy: change.resolvedBy ? nameOf.get(change.resolvedBy)! : null,
      at: change.createdAt.toISOString(),
    })),
  };
}

/** Locks someone's unfinished files, then their role's people, in the order every other change uses. */
async function lockPerson(tx: Transaction, person: Person, id: string): Promise<User> {
  await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.workspaceId, person.workspaceId),
        or(...Object.values(SLOTS).map((slot) => eq(submissions[slot], id))),
        stillOpen(tx),
      ),
    )
    .orderBy(asc(submissions.id))
    .for("update");
  const everyone = await tx
    .select()
    .from(users)
    .where(eq(users.workspaceId, person.workspaceId))
    .orderBy(asc(users.id))
    .for("update");
  const user = everyone.find((each) => each.id === id);
  if (!user) throw missing();
  return user;
}

async function hasColleague(tx: Transaction, { id, workspaceId, role }: User): Promise<boolean> {
  const [others] = await tx
    .select({ total: count() })
    .from(users)
    .where(and(eq(users.workspaceId, workspaceId), eq(users.role, role), eq(users.active, true), ne(users.id, id)));
  return others!.total > 0;
}

/** Someone in every role must always be able to act, or files would get stuck. */
async function requireAnother(tx: Transaction, user: User) {
  const { role } = user;
  if (!(await hasColleague(tx, user))) {
    throw new Problem("conflict", `This is the last active ${ROLE_NAMES[role].toLowerCase()}. Add another before changing this one.`, "status");
  }
}

/** Gives someone's unfinished files to other people in the same role. Returns how many moved. */
async function returnFiles(tx: Transaction, actor: Person, fromId: string, role: Role): Promise<number> {
  if (!isFileRole(role)) return 0;
  const slot = SLOTS[role];
  const files = await tx
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.workspaceId, actor.workspaceId),
        eq(submissions[slot], fromId),
        stillOpen(tx),
      ),
    )
    .orderBy(asc(submissions.deadline), asc(submissions.id));
  for (const file of files) {
    const to = await assigneeFor(tx, actor.workspaceId, role, { except: fromId });
    await applyChange(tx, actor, file, { event: "file.reassigned", set: { [slot]: to }, details: { role, from: fromId, to } });
  }
  return files.length;
}

/** Signs someone out everywhere and shares out their files. Their history stays. */
export async function deactivate(db: Database, person: Person, id: string, requestId: string): Promise<{ filesMoved: number }> {
  await requirePermission(db, person, "manage_people");
  return db.transaction(async (tx) => {
    const user = await lockPerson(tx, person, id);
    if (!user.active) throw new Problem("conflict", `${user.name} is already inactive.`, "status");
    await requireAnother(tx, user);
    await tx.update(users).set({ active: false, updatedAt: new Date() }).where(inWorkspace(person, id));
    await tx.delete(sessions).where(and(eq(sessions.workspaceId, person.workspaceId), eq(sessions.userId, id)));
    const filesMoved = await returnFiles(tx, person, id, user.role);
    await recordEvent(tx, { actor: person, event: "person.deactivated", details: { personId: id, name: user.name, filesMoved }, requestId });
    return { filesMoved };
  });
}

/** Shares out everything someone has open, for a holiday or a day off. They can still sign in. */
export async function handOver(db: Database, person: Person, id: string, requestId: string): Promise<{ filesMoved: number }> {
  await requirePermission(db, person, "reassign");
  return db.transaction(async (tx) => {
    const user = await lockPerson(tx, person, id);
    if (!isFileRole(user.role)) throw new Problem("invalid", `${user.name}'s role doesn't hold files.`);
    if (!(await hasColleague(tx, user))) {
      throw new Problem("conflict", `Nobody else active is a ${ROLE_NAMES[user.role].toLowerCase()}, so these files have nowhere to go.`, "status");
    }
    const filesMoved = await returnFiles(tx, person, id, user.role);
    await recordEvent(tx, { actor: person, event: "person.files_handed_over", details: { personId: id, name: user.name, filesMoved }, requestId });
    return { filesMoved };
  });
}

export async function reactivate(db: Database, person: Person, id: string, requestId: string): Promise<void> {
  await requirePermission(db, person, "manage_people");
  await db.transaction(async (tx) => {
    const user = await lockPerson(tx, person, id);
    if (user.active) throw new Problem("conflict", `${user.name} is already active.`, "status");
    await tx.update(users).set({ active: true, updatedAt: new Date() }).where(inWorkspace(person, id));
    await recordEvent(tx, { actor: person, event: "person.reactivated", details: { personId: id, name: user.name }, requestId });
  });
}

/** Asks for a new role or limit. Nothing changes until someone else approves it. */
export async function requestAccessChange(
  db: Database,
  person: Person,
  id: string,
  input: z.output<typeof ACCESS_CHANGE_INPUT>,
  requestId: string,
): Promise<{ id: string }> {
  await requirePermission(db, person, "request_access_change");
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(inWorkspace(person, id)).for("update");
    if (!user) throw missing();
    if (user.role === input.role && user.authorityLimit === input.authorityLimit) {
      throw new Problem("invalid", `${user.name} already has this role and limit.`);
    }
    const waiting = await tx
      .select({ id: accessChanges.id })
      .from(accessChanges)
      .where(and(eq(accessChanges.workspaceId, person.workspaceId), eq(accessChanges.personId, id), eq(accessChanges.status, "waiting")));
    if (waiting.length) throw new Problem("conflict", `A change for ${user.name} is already waiting for approval.`, "status");
    const [change] = await tx
      .insert(accessChanges)
      .values({ workspaceId: person.workspaceId, personId: id, requestedBy: person.id, ...input })
      .returning();
    await recordEvent(tx, {
      actor: person,
      event: "access_change.requested",
      details: { changeId: change!.id, personId: id, name: user.name, ...input },
      requestId,
    });
    return { id: change!.id };
  });
}

export async function resolveAccessChange(
  db: Database,
  person: Person,
  changeId: string,
  decision: "approve" | "reject",
  requestId: string,
): Promise<void> {
  await requirePermission(db, person, "approve_access_change");
  const mine = and(eq(accessChanges.workspaceId, person.workspaceId), eq(accessChanges.id, changeId));
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ personId: accessChanges.personId }).from(accessChanges).where(mine);
    if (!found) throw new Problem("hidden", "This request doesn't exist, or you don't have access to it.", "hidden");
    const user = await lockPerson(tx, person, found.personId);
    const [change] = await tx.select().from(accessChanges).where(mine).for("update");
    if (change!.status !== "waiting") throw new Problem("conflict", "This request has already been answered.", "status");
    if (change!.requestedBy === person.id) throw new Problem("refused", "You can't approve your own request.", "not_yours");

    const status = decision === "approve" ? "approved" : "rejected";
    await tx.update(accessChanges).set({ status, resolvedBy: person.id, resolvedAt: new Date() }).where(mine);
    if (decision === "approve") {
      const { role, authorityLimit } = change!;
      if (role !== user.role && user.active) await requireAnother(tx, user);
      await tx.update(users).set({ role, authorityLimit, updatedAt: new Date() }).where(inWorkspace(person, user.id));
      if (role !== user.role) await returnFiles(tx, person, user.id, user.role);
    }
    await recordEvent(tx, {
      actor: person,
      event: `access_change.${status}`,
      details: { changeId, personId: user.id, name: user.name, role: change!.role, authorityLimit: change!.authorityLimit },
      requestId,
    });
  });
}
