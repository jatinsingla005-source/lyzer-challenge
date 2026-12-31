import { and, eq, inArray, isNull, max } from "drizzle-orm";
import { differsFromAdvice, reasonFromAdvice } from "@/domain/advice";
import { openFacts } from "@/domain/facts";
import type { Person } from "@/domain/people";
import { claimantNames, maskAll } from "@/domain/views";
import { localDate } from "@/domain/working-time";
import type { Transaction } from "@/server/database/client";
import {
  acknowledgements,
  decisions,
  decisionTimings,
  pastCases,
  workspaces,
} from "@/server/database/schema";
import { Problem } from "@/server/problems";
import { type ActionContext, currentDecision, type Submission } from "./change";
import { concernsOf, currentFacts, currentResults, guideFor } from "./preparation";

async function requireAcknowledged(tx: Transaction, person: Person, recommendationId: string, high: string[]) {
  if (high.length === 0) return;
  const seen = await tx
    .select({ concernId: acknowledgements.concernId })
    .from(acknowledgements)
    .where(
      and(
        eq(acknowledgements.workspaceId, person.workspaceId),
        eq(acknowledgements.recommendationId, recommendationId),
        eq(acknowledgements.acknowledgedBy, person.id),
        inArray(acknowledgements.concernId, high),
      ),
    );
  if (seen.length < high.length) {
    throw new Problem("conflict", "Acknowledge every high concern before you decide.", "status");
  }
}

/** Each decision becomes an example for later files, unless it's reopened. */
async function keepAsPastCase(tx: Transaction, person: Person, file: Submission, decision: typeof decisions.$inferSelect, why: string) {
  const saved = await currentFacts(tx, file);
  const book = openFacts(saved);
  // People on other files will read this, so no claimant is named in it.
  const { reason, conditions } = maskAll({ reason: why, conditions: decision.conditions }, claimantNames(saved));
  const results = await currentResults(tx, file);
  const { rules } = await guideFor(tx, file);
  const failed = results.filter(({ outcome }) => outcome === "fail").map(({ ruleId }) => rules[ruleId].title);
  const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, file.workspaceId));
  const each = (field: string) => book.locations.map((location) => `locations.${location}.${field}`);
  const years = each("yearBuilt").flatMap((key) => book.number(key) ?? []);
  await tx.insert(pastCases).values({
    workspaceId: file.workspaceId,
    decisionId: decision.id,
    label: `${file.reference}-${decision.version}`,
    insuredName: file.insuredName,
    operations: book.text("insured.operations") ?? "Not known",
    states: [...new Set(each("state").flatMap((key) => book.text(key) ?? []))],
    totalValue: file.totalValue,
    oldestBuilding: years.length ? Math.min(...years) : null,
    claimsCount: book.number("history.claims.count") ?? null,
    claimsTotal: book.number("history.claims.total") ?? null,
    issue: failed.length ? `${failed.join(". ")}.` : "No rule failed.",
    decision: decision.kind,
    conditions,
    reason,
    decidedBy: person.role === "senior_underwriter" ? "senior underwriter" : "underwriter",
    decidedOn: localDate(decision.decidedAt, workspace!.timeZone),
  });
}

export async function decide(
  { tx, person, file, apply }: ActionContext,
  kind: "quote" | "decline",
  { reason: note, conditions = null }: { reason?: string | undefined; conditions?: string | null },
) {
  const { latest: advice, high } = await concernsOf(tx, file);
  if (advice) await requireAcknowledged(tx, person, advice.id, high);
  const reason = note ?? reasonFromAdvice(advice?.recommendation, kind, person.role);
  const agreed = !note && advice?.recommendation === kind;
  const [earlier] = await tx
    .select({ version: max(decisions.version) })
    .from(decisions)
    .where(and(eq(decisions.workspaceId, file.workspaceId), eq(decisions.submissionId, file.id)));
  const [decision] = await tx
    .insert(decisions)
    .values({
      workspaceId: file.workspaceId,
      submissionId: file.id,
      version: (earlier?.version ?? 0) + 1,
      kind,
      reason,
      conditions,
      decidedBy: person.id,
      decidedAt: new Date(),
      differsFromAgent: differsFromAdvice(advice?.recommendation, kind, person.role),
    })
    .returning();
  // Agreeing with the agent means agreeing with its reasons, so a later file sees those too.
  await keepAsPastCase(tx, person, file, decision!, agreed ? [reason, ...advice.reasons.map(({ text }) => text)].join(" ") : reason);
  await tx
    .update(decisionTimings)
    .set({ decisionId: decision!.id })
    .where(
      and(
        eq(decisionTimings.workspaceId, file.workspaceId),
        eq(decisionTimings.submissionId, file.id),
        eq(decisionTimings.personId, person.id),
        isNull(decisionTimings.decisionId),
      ),
    );
  await apply({
    event: "decision.recorded",
    move: "decide",
    set: kind === "quote" ? { policyState: "pending" } : {},
    details: { decision: kind, version: decision!.version, reason, automatic: !note, conditions, differsFromAgent: decision!.differsFromAgent, recommendationId: advice?.id ?? null },
  });
}

/** The earlier decision stays in the record. It just stops being the current one. */
export async function reopen({ tx, person, file, apply }: ActionContext, reason: string) {
  const decision = (await currentDecision(tx, file))!;
  await tx
    .update(decisions)
    .set({ replacedAt: new Date() })
    .where(and(eq(decisions.workspaceId, file.workspaceId), eq(decisions.id, decision.id)));
  await tx
    .update(pastCases)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(pastCases.workspaceId, file.workspaceId), eq(pastCases.decisionId, decision.id)));
  const senior = person.role === "senior_underwriter";
  await apply({
    event: "decision.reopened",
    move: senior ? "reopen_with_senior" : "reopen_with_underwriter",
    set: {
      // The underwriter who had the file can still follow it.
      ...(senior ? { seniorId: person.id, referredBy: file.referredBy ?? file.underwriterId } : {}),
      ...(decision.kind === "quote" ? { policyState: "pending" as const } : {}),
    },
    details: { reason, version: decision.version },
  });
}
