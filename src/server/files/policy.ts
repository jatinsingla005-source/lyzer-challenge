import { and, eq } from "drizzle-orm";
import type { PolicySystem } from "@/policy-system";
import { recordEvent } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { decisions, submissions } from "@/server/database/schema";
import { lockFile } from "./change";

/**
 * Tells the policy system about a file's quotes: price the current one, hold any that was
 * reopened. Every call can be repeated safely. The file stays locked, so an older answer can
 * never replace a newer one. It doesn't change the file's version, because nobody edited it.
 */
export async function syncPolicy(db: Database, policy: PolicySystem, workspaceId: string, fileId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await lockFile(tx, workspaceId, fileId);
    if (file.policyState !== "pending") return;
    const quotes = await tx
      .select()
      .from(decisions)
      .where(and(eq(decisions.workspaceId, workspaceId), eq(decisions.submissionId, fileId), eq(decisions.kind, "quote")));

    for (const { id } of quotes.filter(({ replacedAt }) => replacedAt)) await policy.hold(workspaceId, id);
    const current = quotes.find(({ replacedAt }) => !replacedAt);
    if (current) {
      await policy.requestPricing({
        decisionId: current.id,
        workspaceId,
        reference: file.reference,
        insuredName: file.insuredName,
        conditions: current.conditions,
      });
    }

    const policyState = current ? "recorded" : "on_hold";
    await tx
      .update(submissions)
      .set({ policyState })
      .where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, fileId)));
    await recordEvent(tx, {
      actor: { kind: "system", workspaceId },
      event: `policy.${policyState}`,
      submissionId: fileId,
    });
  });
}

/** Tries again for every file the policy system hasn't confirmed. Returns how many are still waiting. */
export async function retryPolicy(db: Database, policy: PolicySystem): Promise<number> {
  const waiting = await db
    .select({ id: submissions.id, workspaceId: submissions.workspaceId })
    .from(submissions)
    .where(eq(submissions.policyState, "pending"));
  let failed = 0;
  for (const { id, workspaceId } of waiting) {
    await syncPolicy(db, policy, workspaceId, id).catch(() => (failed += 1));
  }
  return failed;
}
