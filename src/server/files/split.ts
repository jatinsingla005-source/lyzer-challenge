import { and, eq, inArray, isNull } from "drizzle-orm";
import { documents, emails } from "@/server/database/schema";
import { Problem } from "@/server/problems";
import type { ActionContext } from "./change";
import { createSubmission } from "./inbox";

/**
 * One email, two businesses. The chosen documents and a copy of the email become a new submission,
 * and both files are read again.
 */
export async function splitFile(context: ActionContext, { documentIds }: { documentIds: string[] }): Promise<{ submissionId: string }> {
  const { tx, person, file, apply } = context;
  const mine = and(eq(documents.workspaceId, file.workspaceId), eq(documents.submissionId, file.id), isNull(documents.replacedBy));
  const all = await tx.select({ id: documents.id, name: documents.name }).from(documents).where(mine);
  const moving = all.filter(({ id }) => documentIds.includes(id));
  if (moving.length < new Set(documentIds).size) throw new Problem("invalid", "Choose documents from this file.");
  if (moving.length === all.length) throw new Problem("invalid", "Leave at least one document in this file.");
  const [original] = await tx
    .select()
    .from(emails)
    .where(and(eq(emails.workspaceId, file.workspaceId), eq(emails.submissionId, file.id), eq(emails.kind, "submission")));
  if (!original) throw new Problem("conflict", "The email that came with this file can't be found.");

  const [copy] = await tx
    .insert(emails)
    .values({ ...original, id: undefined, createdAt: undefined, kind: "other", submissionId: null, messageId: `${original.messageId}#split-${file.version}` })
    .returning();
  await tx
    .update(documents)
    .set({ submissionId: null, emailId: copy!.id })
    .where(and(mine, inArray(documents.id, documentIds)));
  const created = await createSubmission(tx, person, copy!);
  if (created.result !== "new_submission") throw new Error("A split always makes a new submission.");
  await apply({
    event: "file.split",
    move: "facts_changed",
    details: { submissionId: created.submissionId, documents: moving.map(({ name }) => name) },
  });
  return { submissionId: created.submissionId };
}
