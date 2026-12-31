import { and, eq, isNull, sql } from "drizzle-orm";
import type { Actor, Person } from "@/domain/people";
import { type Action, can, type FileAccess } from "@/domain/permissions";
import { type Move, nextStatus, STATUS_NAMES } from "@/domain/statuses";
import { recordEvent } from "@/server/audit";
import type { Database, Queryable, Transaction } from "@/server/database/client";
import { auditEvents, decisions, emails, facts, guidanceVersions, guideVersions, submissions } from "@/server/database/schema";
import { enqueuePreparation } from "@/server/jobs/preparation";
import { changedProblem, Problem, refusalProblem } from "@/server/problems";

export type Submission = typeof submissions.$inferSelect;

export const NO_FILE = "This file doesn't exist, or you don't have access to it.";

export async function lockFile(tx: Transaction, workspaceId: string, id: string): Promise<Submission> {
  const [file] = await tx
    .select()
    .from(submissions)
    .where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, id)))
    .for("update");
  if (!file) throw new Problem("hidden", NO_FILE, "hidden");
  return file;
}

export type CurrentDecision = typeof decisions.$inferSelect;

export async function currentDecision(db: Queryable, file: Submission): Promise<CurrentDecision | undefined> {
  const [decision] = await db
    .select()
    .from(decisions)
    .where(
      and(eq(decisions.workspaceId, file.workspaceId), eq(decisions.submissionId, file.id), isNull(decisions.replacedAt)),
    );
  return decision;
}

export const CLOSED_BY_COMPLIANCE = "Closed by compliance.";

export function toAccess(file: Submission, decidedBy: string | null, replySent: boolean): FileAccess {
  return {
    workspaceId: file.workspaceId,
    status: file.status,
    sent: file.sentAt !== null,
    referredBy: file.referredBy,
    assigned: { assistant: file.assistantId, underwriter: file.underwriterId, senior: file.seniorId },
    decidedBy,
    replySent,
    totalValue: file.totalValue,
    failedRules: file.failedRules,
    updating: file.updatingSince !== null,
    closedByCompliance: file.status === "closed" && file.closedReason === CLOSED_BY_COMPLIANCE && file.failedRules.includes("K03"),
  };
}

export async function accessTo(db: Queryable, file: Submission): Promise<FileAccess> {
  const decision = await currentDecision(db, file);
  if (!decision) return toAccess(file, null, false);
  const sent = await db
    .select({ id: emails.id })
    .from(emails)
    .where(and(eq(emails.workspaceId, file.workspaceId), eq(emails.decisionId, decision.id), eq(emails.status, "sent")));
  return toAccess(file, decision.decidedBy, sent.length > 0);
}

export interface Change {
  /** What happened, such as "decision.recorded". */
  event: string;
  move?: Move;
  /** Starts another round for a file that's already preparing, because something new arrived. */
  restart?: boolean;
  set?: Partial<typeof submissions.$inferInsert>;
  details?: Record<string, unknown>;
  requestId?: string;
}

/**
 * The only code that changes a file. The status, the version and the audit event are saved
 * together. If any of them fails, none of them happens.
 */
export async function applyChange(tx: Transaction, actor: Actor, file: Submission, change: Change): Promise<Submission> {
  const status = change.move ? nextStatus(file.status, change.move) : file.status;
  if (!status) {
    throw new Problem("conflict", `This can't be done while the file is "${STATUS_NAMES[file.status]}".`, "status");
  }
  const starting = status === "preparing" && (file.status !== "preparing" || change.restart === true);
  const [updated] = await tx
    .update(submissions)
    .set({
      ...change.set,
      // A referral ends when the file goes back to be prepared.
      ...(status === "preparing" || status === "needs_information" ? { referredBy: null } : {}),
      // A new round, or a file that moves on, has no use for a change to the old report.
      ...(starting || status !== file.status ? { updatingSince: null } : {}),
      ...(starting ? await nextPreparation(tx, file) : {}),
      status,
      ...(status === file.status ? {} : { statusSince: new Date() }),
      version: file.version + 1,
      updatedAt: new Date(),
    })
    .where(
      and(eq(submissions.workspaceId, file.workspaceId), eq(submissions.id, file.id), eq(submissions.version, file.version)),
    )
    .returning();
  if (!updated) throw changedProblem();

  await recordEvent(tx, {
    actor,
    event: change.event,
    submissionId: file.id,
    requestId: change.requestId,
    details: { ...change.details, ...(status === file.status ? {} : { from: file.status, to: status }) },
  });
  if (starting) {
    await enqueuePreparation(tx, { workspaceId: file.workspaceId, submissionId: file.id, preparation: updated.preparation });
  }
  return updated;
}

/**
 * Each round of preparation uses the rules published when it starts and begins with the facts
 * from the round before. Earlier rounds are never overwritten.
 */
async function nextPreparation(tx: Transaction, file: Submission) {
  const published = async (table: typeof guideVersions | typeof guidanceVersions) => {
    const [version] = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.workspaceId, file.workspaceId), eq(table.status, "published")));
    if (!version) throw new Error(`Workspace ${file.workspaceId} has no published rules or guidance.`);
    return version.id;
  };
  const preparation = file.preparation + 1;
  await tx.execute(sql`
    insert into ${facts} (workspace_id, submission_id, preparation, key, observed, accepted, status, corrected_by, reason)
    select workspace_id, submission_id, ${preparation}, key, observed, accepted, status, corrected_by, reason
    from ${facts}
    where workspace_id = ${file.workspaceId} and submission_id = ${file.id} and preparation = ${file.preparation}`);
  return {
    preparation,
    guideVersionId: await published(guideVersions),
    guidanceVersionId: await published(guidanceVersions),
  };
}

export interface ActionRequest {
  fileId: string;
  /** The version the person was looking at. */
  version: number;
  /** Set once per click. The same click sent twice counts once. */
  requestId: string;
}

export interface ActionContext {
  tx: Transaction;
  person: Person;
  file: Submission;
  access: FileAccess;
  /** Changes the file and moves on to the new version of it. */
  apply(change: Omit<Change, "requestId">): Promise<Submission>;
  /** Records something that leaves the file itself as it was, so nobody's open copy goes out of date. */
  record(event: string, details?: Record<string, unknown>): Promise<void>;
}

/**
 * Checks everything about a person's action, then runs it in one transaction. Returns
 * undefined when the same click was already handled.
 */
export async function actOnFile<T>(
  db: Database,
  person: Person,
  action: Action,
  request: ActionRequest,
  work: (context: ActionContext) => Promise<T>,
): Promise<T | undefined> {
  const { fileId, version, requestId } = request;
  try {
    return await db.transaction(async (tx) => {
      const file = await lockFile(tx, person.workspaceId, fileId);
      const [repeated] = await tx
        .select({ actorId: auditEvents.actorId, submissionId: auditEvents.submissionId })
        .from(auditEvents)
        .where(and(eq(auditEvents.workspaceId, person.workspaceId), eq(auditEvents.requestId, requestId)));
      if (repeated) {
        if (repeated.actorId === person.id && repeated.submissionId === fileId) return undefined;
        throw new Problem("conflict", "This request has already been used. Try again.");
      }

      const access = await accessTo(tx, file);
      const permission = can(person, action, access);
      const mayTry = permission.allowed === true || !["hidden", "role"].includes((permission as { why: string }).why);
      if (mayTry && file.version !== version) throw changedProblem();
      if (permission.allowed === false) throw refusalProblem(permission);

      let firstChange = true;
      const context: ActionContext = {
        tx,
        person,
        file,
        access,
        async apply(change) {
          context.file = await applyChange(tx, person, context.file, { ...change, requestId: firstChange ? requestId : undefined });
          firstChange = false;
          return context.file;
        },
        async record(event, details) {
          await recordEvent(tx, { actor: person, event, submissionId: fileId, details, requestId: firstChange ? requestId : undefined });
          firstChange = false;
        },
      };
      const result = await work(context);
      if (firstChange) throw new Error(`${action} finished without recording anything.`);
      return result;
    });
  } catch (error) {
    if (error instanceof Problem && error.why) await recordRefusal(db, person, action, fileId, error.why);
    throw error;
  }
}

/** Refused attempts are kept too. This runs after the failed transaction, so it isn't undone with it. */
export async function recordRefusal(db: Database, person: Person, action: Action, fileId: string | null, why: string) {
  await db.transaction(async (tx) => {
    const [file] = fileId
      ? await tx
          .select({ id: submissions.id })
          .from(submissions)
          .where(and(eq(submissions.workspaceId, person.workspaceId), eq(submissions.id, fileId)))
      : [];
    // An ID that isn't in this workspace is noted only as unknown, so nothing links the two.
    await recordEvent(tx, {
      actor: person,
      event: "action.refused",
      submissionId: file?.id,
      details: { action, why, ...(fileId && !file ? { unknownFile: true } : {}) },
    });
  });
}
