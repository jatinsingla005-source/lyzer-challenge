import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Person } from "@/domain/people";
import { recordEvent } from "@/server/audit";
import type { Database, Transaction } from "@/server/database/client";
import { documents, emails } from "@/server/database/schema";
import { requirePermission } from "@/server/permission";
import { Problem } from "@/server/problems";
import { lockFile } from "./change";
import { attachReply, createSubmission, type Received, unsortedEmails } from "./inbox";

export const SORT_INPUT = z.discriminatedUnion("as", [
  z.strictObject({ as: z.literal("submission") }),
  z.strictObject({ as: z.literal("attach"), fileId: z.uuid() }),
  z.strictObject({ as: z.literal("done") }),
]);
export type SortInput = z.output<typeof SORT_INPUT>;

/** Emails that didn't match a file and aren't clearly submissions. */
export async function listOtherEmails(db: Database, person: Person) {
  await requirePermission(db, person, "sort_email");
  const waiting = await unsortedEmails(db, person.workspaceId);
  const attached = await db
    .select({ emailId: documents.emailId, name: documents.name })
    .from(documents)
    .where(eq(documents.workspaceId, person.workspaceId));
  return waiting.map(({ id, fromName, fromEmail, subject, text, at }) => ({
    id,
    fromName,
    fromEmail,
    subject,
    text,
    at: at.toISOString(),
    attachments: attached.filter(({ emailId }) => emailId === id).map(({ name }) => name),
  }));
}

async function sort(tx: Transaction, person: Person, emailId: string, input: SortInput, requestId: string): Promise<Received> {
  const mine = and(eq(emails.workspaceId, person.workspaceId), eq(emails.id, emailId));
  // The file is locked before the email, in the same order as everywhere else.
  const file = input.as === "attach" ? await lockFile(tx, person.workspaceId, input.fileId) : undefined;
  const [email] = await tx.select().from(emails).where(mine).for("update");
  if (!email || email.kind !== "other") {
    if (email?.sortedAt) throw new Problem("conflict", "This email has already been sorted.");
    throw new Problem("hidden", "This email doesn't exist, or you don't have access to it.", "hidden");
  }
  if (email.sortedAt) throw new Problem("conflict", "This email has already been sorted.");
  await tx.update(emails).set({ sortedBy: person.id, sortedAt: new Date() }).where(mine);

  if (file) return attachReply(tx, person, file, email, requestId);
  if (input.as === "submission") return createSubmission(tx, person, email, requestId);
  await recordEvent(tx, { actor: person, event: "email.set_aside", details: { emailId }, requestId });
  return { result: "other", emailId };
}

export async function sortEmail(db: Database, person: Person, emailId: string, input: SortInput, requestId: string): Promise<Received> {
  await requirePermission(db, person, "sort_email");
  return db.transaction((tx) => sort(tx, person, emailId, input, requestId));
}
