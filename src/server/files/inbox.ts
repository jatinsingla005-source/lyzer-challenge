import { createHash } from "node:crypto";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { Person, System } from "@/domain/people";
import { deadlineFor } from "@/domain/working-time";
import { recordEvent } from "@/server/audit";
import type { Queryable, Transaction } from "@/server/database/client";
import { brokers, documents, emails, submissions, workspaces } from "@/server/database/schema";
import { assigneeFor } from "@/server/files/assignment";
import { applyChange, type Change, lockFile, type Submission } from "@/server/files/change";
import type { Attachment, IncomingEmail } from "@/server/workspaces/reference-data";

export type Received =
  | { result: "repeat" }
  | { result: "new_submission" | "reply" | "message"; submissionId: string }
  | { result: "other"; emailId: string };

type SavedEmail = typeof emails.$inferSelect;

const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1).toLowerCase();

/** The firm behind an address. An unknown firm is kept as its domain, and rule K02 then flags it. */
async function brokerFor(db: Queryable, workspaceId: string, address: string): Promise<string> {
  const all = await db.select().from(brokers).where(eq(brokers.workspaceId, workspaceId));
  const match =
    all.find(({ email }) => email.toLowerCase() === address.toLowerCase()) ??
    all.find(({ email }) => domainOf(email) === domainOf(address));
  return match?.firm ?? domainOf(address);
}

/**
 * The file an email belongs to: by the thread first, then by our reference in the subject.
 * "unsure" means it names one of our files but comes from another firm, so a person chooses.
 */
async function threadOf(tx: Transaction, workspaceId: string, email: IncomingEmail): Promise<{ fileId: string } | "unsure" | undefined> {
  if (email.inReplyTo) {
    const [earlier] = await tx
      .select({ submissionId: emails.submissionId })
      .from(emails)
      .where(and(eq(emails.workspaceId, workspaceId), eq(emails.messageId, email.inReplyTo)));
    if (earlier?.submissionId) return { fileId: earlier.submissionId };
  }
  const reference = /\bTCI-\d{3,}\b/i.exec(email.subject)?.[0]?.toUpperCase();
  if (!reference) return undefined;
  const [file] = await tx
    .select({ id: submissions.id, brokerEmail: submissions.brokerEmail })
    .from(submissions)
    .where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.reference, reference)));
  if (!file) return undefined;
  return domainOf(file.brokerEmail) === domainOf(email.from.email) ? { fileId: file.id } : "unsure";
}

/** Saves the email first, so nothing is lost. Returns undefined when this message was already received. */
async function saveEmail(tx: Transaction, workspaceId: string, email: IncomingEmail): Promise<SavedEmail | undefined> {
  const [saved] = await tx
    .insert(emails)
    .values({
      workspaceId,
      kind: "other",
      status: "received",
      messageId: email.messageId,
      inReplyTo: email.inReplyTo,
      fromName: email.from.name,
      fromEmail: email.from.email,
      toEmail: email.to,
      subject: email.subject,
      text: email.text,
      at: email.at,
    })
    .onConflictDoNothing({ target: [emails.workspaceId, emails.messageId] })
    .returning();
  return saved;
}

async function saveDocuments(tx: Transaction, { workspaceId, id }: SavedEmail, attachments: Attachment[]) {
  if (attachments.length === 0) return;
  await tx.insert(documents).values(
    attachments.map(({ name, type, content }) => ({
      workspaceId,
      emailId: id,
      name,
      type,
      size: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
      content,
    })),
  );
}

/** Puts an email and its attachments on a file. A new copy under the same name replaces the old one, which stays in the record. */
async function placeOnFile(tx: Transaction, { workspaceId, id }: SavedEmail, kind: "submission" | "reply", submissionId: string) {
  await tx.update(emails).set({ kind, submissionId }).where(and(eq(emails.workspaceId, workspaceId), eq(emails.id, id)));
  const added = await tx
    .update(documents)
    .set({ submissionId })
    .where(and(eq(documents.workspaceId, workspaceId), eq(documents.emailId, id)))
    .returning({ id: documents.id, name: documents.name });
  for (const document of added) {
    await tx
      .update(documents)
      .set({ replacedBy: document.id })
      .where(
        and(
          eq(documents.workspaceId, workspaceId),
          eq(documents.submissionId, submissionId),
          eq(documents.name, document.name),
          isNull(documents.replacedBy),
          ne(documents.id, document.id),
        ),
      );
  }
  return added.map(({ name }) => name);
}

/** Takes in one email: save it, skip repeats, match replies, then sort the rest. */
export async function receiveEmail(tx: Transaction, workspaceId: string, email: IncomingEmail): Promise<Received> {
  const system: System = { kind: "system", workspaceId };
  const saved = await saveEmail(tx, workspaceId, email);
  if (!saved) {
    await recordEvent(tx, { actor: system, event: "email.repeated", details: { messageId: email.messageId } });
    return { result: "repeat" };
  }

  await saveDocuments(tx, saved, email.attachments);
  const thread = await threadOf(tx, workspaceId, email);
  if (thread && thread !== "unsure") return attachReply(tx, system, await lockFile(tx, workspaceId, thread.fileId), saved);
  if (!thread && email.attachments.length) return createSubmission(tx, system, saved);

  await recordEvent(tx, { actor: system, event: "email.needs_sorting", details: { emailId: saved.id } });
  return { result: "other", emailId: saved.id };
}

/** Before a decision, a reply starts another round of preparation. After one, only a person can reopen the file. */
export async function attachReply(
  tx: Transaction,
  actor: Person | System,
  file: Submission,
  saved: SavedEmail,
  requestId?: string,
): Promise<Received> {
  const attachments = await placeOnFile(tx, saved, "reply", file.id);

  const waits = ["received", "decided", "compliance_hold"].includes(file.status);
  const next: Pick<Change, "move" | "restart" | "set"> = waits
    ? {}
    : file.status === "preparing"
      ? { restart: true }
      : file.status === "closed"
        ? { move: "broker_returned", set: { closedReason: null } }
        : { move: file.status === "failed" ? "retry" : "broker_replied" };
  await applyChange(tx, actor, file, {
    event: waits ? "email.message_received" : "email.reply_received",
    ...next,
    details: { emailId: saved.id, from: saved.fromEmail, attachments },
    requestId,
  });
  return { result: waits ? "message" : "reply", submissionId: file.id };
}

export async function createSubmission(
  tx: Transaction,
  actor: Person | System,
  saved: SavedEmail,
  requestId?: string,
): Promise<Received> {
  const { workspaceId } = saved;
  const assistantId = await assigneeFor(tx, workspaceId, "assistant");
  const [workspace] = await tx
    .update(workspaces)
    .set({ nextReference: sql`${workspaces.nextReference} + 1` })
    .where(eq(workspaces.id, workspaceId))
    .returning({ next: workspaces.nextReference, timeZone: workspaces.timeZone });
  const [file] = await tx
    .insert(submissions)
    .values({
      workspaceId,
      reference: `TCI-${workspace!.next - 1}`,
      // The Reader replaces this with the insured's name. Until then the subject is all we know.
      insuredName: saved.subject,
      brokerFirm: await brokerFor(tx, workspaceId, saved.fromEmail),
      brokerContact: saved.fromName,
      brokerEmail: saved.fromEmail,
      // When it reached us, not the date on the email, which can be days older.
      receivedAt: saved.createdAt,
      deadline: deadlineFor(saved.createdAt, null, workspace!.timeZone),
      assistantId,
    })
    .returning();
  const attachments = await placeOnFile(tx, saved, "submission", file!.id);
  await recordEvent(tx, {
    actor,
    event: "submission.received",
    submissionId: file!.id,
    requestId,
    details: {
      reference: file!.reference,
      emailId: saved.id,
      from: saved.fromEmail,
      attachments,
    },
  });
  // Preparing starts by itself, so nobody has to notice a new file first.
  await applyChange(tx, { kind: "system", workspaceId }, file!, { event: "file.preparing", move: "start_preparing" });
  return { result: "new_submission", submissionId: file!.id };
}

/** Emails nobody has matched yet, oldest first. */
export const unsortedEmails = (db: Queryable, workspaceId: string) =>
  db
    .select()
    .from(emails)
    .where(
      and(eq(emails.workspaceId, workspaceId), eq(emails.kind, "other"), isNull(emails.submissionId), isNull(emails.sortedAt)),
    )
    .orderBy(emails.at);
