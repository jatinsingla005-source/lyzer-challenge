import { and, eq, isNull } from "drizzle-orm";
import type { Person } from "@/domain/people";
import { visibilityOf } from "@/domain/permissions";
import { activeMilliseconds } from "@/domain/working-time";
import type { Database } from "@/server/database/client";
import { decisionTimings, fileOpenings } from "@/server/database/schema";
import { Problem } from "@/server/problems";
import { accessTo, lockFile, NO_FILE } from "./change";

const DECIDING = { with_underwriter: "underwriter", with_senior: "senior_underwriter" } as const;

/**
 * The page calls this while someone has a file open and is active. It marks the file as seen,
 * and adds up how long the person deciding it really spends, leaving out breaks.
 */
export async function recordViewing(db: Database, person: Person, fileId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await lockFile(tx, person.workspaceId, fileId);
    if (["none", "count"].includes(visibilityOf(person, await accessTo(tx, file)))) throw new Problem("hidden", NO_FILE, "hidden");
    const { workspaceId, id: submissionId, preparation, status } = file;
    const personId = person.id;
    await tx
      .insert(fileOpenings)
      .values({ workspaceId, submissionId, personId, openedAt: now })
      .onConflictDoUpdate({ target: [fileOpenings.submissionId, fileOpenings.personId], set: { openedAt: now } });

    const deciding = status === "with_underwriter" || status === "with_senior";
    if (!deciding || DECIDING[status] !== person.role) return;
    const [open] = await tx
      .select()
      .from(decisionTimings)
      .where(
        and(
          eq(decisionTimings.workspaceId, workspaceId),
          eq(decisionTimings.submissionId, submissionId),
          eq(decisionTimings.personId, personId),
          isNull(decisionTimings.decisionId),
        ),
      );
    if (!open) {
      await tx
        .insert(decisionTimings)
        .values({ workspaceId, submissionId, personId, preparation, startedAt: now, lastSeenAt: now });
      return;
    }
    await tx
      .update(decisionTimings)
      .set({ activeMs: open.activeMs + activeMilliseconds(open.lastSeenAt, now), lastSeenAt: now, preparation })
      .where(eq(decisionTimings.id, open.id));
  });
}
