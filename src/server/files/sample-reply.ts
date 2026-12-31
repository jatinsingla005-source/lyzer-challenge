import { and, desc, eq } from "drizzle-orm";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import type { Database, Queryable } from "@/server/database/client";
import { emails } from "@/server/database/schema";
import { refusalProblem, Problem } from "@/server/problems";
import { SAMPLES, sampleEmail } from "@/server/workspaces/reference-data";
import { accessTo, lockFile, type Submission } from "./change";
import { receiveEmail, type Received } from "./inbox";

/** The samples whose broker answers when asked. */
export const REPLIES = SAMPLES.filter((sample) => ["demo-02-delmar", "demo-03-two-warehouses", "demo-04-orrin"].includes(sample));
const byMessage = () => new Map(REPLIES.map((sample) => [sampleEmail(sample, "email").messageId, sample]));

/** The question we sent and the sample broker's answer to it, while the file is waiting for one. */
async function waitingReply(db: Queryable, file: Submission) {
  if (file.status !== "waiting_for_broker") return undefined;
  const letters = await db
    .select({ kind: emails.kind, status: emails.status, messageId: emails.messageId })
    .from(emails)
    .where(and(eq(emails.workspaceId, file.workspaceId), eq(emails.submissionId, file.id)))
    .orderBy(desc(emails.at));
  const samples = byMessage();
  const sample = letters.map(({ messageId }) => samples.get(messageId)).find((each) => each !== undefined);
  const question = letters.find(({ kind, status }) => kind === "query" && status === "sent");
  // The sample broker answers once.
  return sample && question && !letters.some(({ kind }) => kind === "reply") ? { sample, question: question.messageId } : undefined;
}

export const hasSampleReply = async (db: Queryable, file: Submission) => (await waitingReply(db, file)) !== undefined;

/** Stands in for the broker in the demo. The reply comes through the same inbox as any other email. */
export async function simulateReply(db: Database, person: Person, fileId: string, requestId: string): Promise<Received> {
  return db.transaction(async (tx) => {
    const file = await lockFile(tx, person.workspaceId, fileId);
    const permission = can(person, "add_note", await accessTo(tx, file));
    if (permission.allowed === false) throw refusalProblem(permission);
    const messageId = `<reply-${requestId}@example.com>`;
    const mine = and(eq(emails.workspaceId, person.workspaceId), eq(emails.messageId, messageId));
    if (await tx.$count(emails, mine)) return { result: "repeat" };
    const waiting = await waitingReply(tx, file);
    if (!waiting) throw new Problem("conflict", "The sample broker has no reply to send for this file.");
    const reply = sampleEmail(waiting.sample, "reply");
    return receiveEmail(tx, person.workspaceId, {
      ...reply,
      messageId,
      inReplyTo: waiting.question,
      at: new Date(),
    });
  });
}
