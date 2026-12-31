import { and, eq } from "drizzle-orm";
import { businessKey } from "@/domain/names";
import type { Queryable } from "@/server/database/client";
import { brokers, emails } from "@/server/database/schema";
import { Problem } from "@/server/problems";
import type { ActionContext, Submission } from "./change";

/**
 * A stranger could write in to learn about a business. Until someone has checked who they are,
 * nothing is sent to a firm that isn't on our list. The first email that goes out settles it.
 */
export async function mustConfirmSender(db: Queryable, file: Submission): Promise<boolean> {
  const listed = await db.select({ firm: brokers.firm }).from(brokers).where(eq(brokers.workspaceId, file.workspaceId));
  if (listed.some(({ firm }) => businessKey(firm) === businessKey(file.brokerFirm))) return false;
  const written = await db.$count(
    emails,
    and(eq(emails.workspaceId, file.workspaceId), eq(emails.submissionId, file.id), eq(emails.status, "sent")),
  );
  return written === 0;
}

export async function requireKnownSender({ tx, file, record }: ActionContext, confirmed = false): Promise<void> {
  if (!(await mustConfirmSender(tx, file))) return;
  if (!confirmed) {
    throw new Problem("conflict", `${file.brokerEmail} isn't on our broker list. Check who they are, then confirm before you send anything.`, "status");
  }
  await record("sender.confirmed", { email: file.brokerEmail });
}
