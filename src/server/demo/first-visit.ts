import { and, eq } from "drizzle-orm";
import type { Person } from "@/domain/people";
import type { Queryable } from "@/server/database/client";
import { auditEvents, users } from "@/server/database/schema";

/** Whether this visitor has already been the assistant. If they have, sending reports on is theirs to do. */
export async function assistantHasStarted(db: Queryable, { workspaceId }: Pick<Person, "workspaceId">): Promise<boolean> {
  const found = await db
    .select({ id: auditEvents.id })
    .from(auditEvents)
    .innerJoin(users, and(eq(users.workspaceId, auditEvents.workspaceId), eq(users.id, auditEvents.actorId)))
    .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.event, "person.signed_in"), eq(users.role, "assistant")))
    .limit(1);
  return found.length > 0;
}
