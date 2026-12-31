import { createHash } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import type { Actor } from "@/domain/people";
import type { Queryable, Transaction } from "@/server/database/client";
import { auditEvents, workspaces } from "@/server/database/schema";

export type AuditEvent = typeof auditEvents.$inferSelect;

export interface AuditEntry {
  actor: Actor;
  /** What happened, such as "decision.recorded". */
  event: string;
  submissionId?: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

const START = "0".repeat(64);

/** The same text for the same content, whatever order the keys are in. Postgres reorders them. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, each]) => `${JSON.stringify(key)}:${canonicalJson(each)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

type HashedEvent = Omit<AuditEvent, "id" | "hash">;

function hashOf(event: HashedEvent): string {
  const content: Record<keyof HashedEvent, unknown> = {
    workspaceId: event.workspaceId,
    position: event.position,
    at: event.at.toISOString(),
    actorKind: event.actorKind,
    actorId: event.actorId,
    actorName: event.actorName,
    event: event.event,
    submissionId: event.submissionId,
    details: event.details,
    requestId: event.requestId,
    previousHash: event.previousHash,
  };
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

const nameOf = (actor: Actor) =>
  actor.kind === "person" ? actor.name : actor.kind === "agent" ? `agent:${actor.name}` : "Tarnfield Ledger";

/** Adds one event. Call it inside the transaction that makes the change, so they succeed or fail together. */
export async function recordEvent(tx: Transaction, entry: AuditEntry): Promise<void> {
  const { workspaceId } = entry.actor;
  // Events in one workspace take turns, so no two can share a position or a previous hash.
  await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("no key update");
  const [last] = await tx
    .select({ position: auditEvents.position, hash: auditEvents.hash })
    .from(auditEvents)
    .where(eq(auditEvents.workspaceId, workspaceId))
    .orderBy(desc(auditEvents.position))
    .limit(1);
  const event = {
    workspaceId,
    position: (last?.position ?? 0) + 1,
    at: new Date(),
    actorKind: entry.actor.kind,
    actorId: entry.actor.kind === "person" ? entry.actor.id : null,
    actorName: nameOf(entry.actor),
    event: entry.event,
    submissionId: entry.submissionId ?? null,
    // What Postgres will store, so the hash matches when it's read back.
    details: JSON.parse(JSON.stringify(entry.details ?? {})) as Record<string, unknown>,
    requestId: entry.requestId ?? null,
    previousHash: last?.hash ?? START,
  };
  await tx.insert(auditEvents).values({ ...event, hash: hashOf(event) });
}

export async function auditTrail(db: Queryable, workspaceId: string, submissionId?: string): Promise<AuditEvent[]> {
  return db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.workspaceId, workspaceId), submissionId ? eq(auditEvents.submissionId, submissionId) : undefined))
    .orderBy(asc(auditEvents.position));
}

export type ChainCheck = { intact: true; events: number } | { intact: false; events: number; brokenAt: number };

/** Finds the first event that was changed, removed or added outside the product. */
export async function checkChain(db: Queryable, workspaceId: string): Promise<ChainCheck> {
  const events = await auditTrail(db, workspaceId);
  let previousHash = START;
  for (const [index, event] of events.entries()) {
    if (event.position !== index + 1 || event.previousHash !== previousHash || event.hash !== hashOf(event)) {
      return { intact: false, events: events.length, brokenAt: index + 1 };
    }
    previousHash = event.hash;
  }
  return { intact: true, events: events.length };
}
