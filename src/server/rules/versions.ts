import { and, desc, eq, inArray, isNotNull, max, ne } from "drizzle-orm";
import { z } from "zod";
import type { Group } from "@/domain/grouping";
import { changeGuide, type Guide, guideChangesSchema, guideDifferences } from "@/domain/guide";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { localDate } from "@/domain/working-time";
import { recordEvent } from "@/server/audit";
import type { Database, Transaction } from "@/server/database/client";
import { guidanceVersions, guideVersions, submissions, users, workspaces } from "@/server/database/schema";
import { concernsOf, currentFacts, judge } from "@/server/files/preparation";
import { requirePermission } from "@/server/permission";
import { Problem } from "@/server/problems";

type GuideVersion = typeof guideVersions.$inferSelect;

const reason = z.string().trim().min(1, "Give a reason.").max(2_000);
/** Either new values, or an earlier version to go back to. */
export const DRAFT_INPUT = z.union([
  z.strictObject({ changes: guideChangesSchema, reason }),
  z.strictObject({ copyOf: z.uuid(), reason }),
]);

const missing = () => new Problem("hidden", "This version doesn't exist, or you don't have access to it.", "hidden");
const inWorkspace = (person: Person, id: string) => and(eq(guideVersions.workspaceId, person.workspaceId), eq(guideVersions.id, id));
const WAITING = ["draft", "approved"] as const;

/** Everyone sees the rules in use. Only some roles see drafts and earlier versions. */
export async function listRules(db: Database, person: Person) {
  const all = can(person, "see_every_version").allowed === true;
  const { workspaceId } = person;
  const people = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.workspaceId, workspaceId));
  const nameOf = (id: string | null) => people.find((each) => each.id === id)?.name ?? null;
  const shape = <T>({ id, version, status, reason, draftedBy, draftedAt, approvedBy, publishedAt, content }: Omit<GuideVersion, "content"> & { content: T }) => ({
    id,
    version,
    status,
    reason,
    draftedBy: nameOf(draftedBy),
    draftedAt: draftedAt.toISOString(),
    approvedBy: nameOf(approvedBy),
    publishedAt: publishedAt?.toISOString() ?? null,
    content,
  });
  const guides = await db
    .select()
    .from(guideVersions)
    .where(and(eq(guideVersions.workspaceId, workspaceId), all ? undefined : eq(guideVersions.status, "published")))
    .orderBy(desc(guideVersions.version));
  const guidance = await db
    .select()
    .from(guidanceVersions)
    .where(and(eq(guidanceVersions.workspaceId, workspaceId), all ? undefined : eq(guidanceVersions.status, "published")))
    .orderBy(desc(guidanceVersions.version));
  return { guides: guides.map((each) => shape(each)), guidance: guidance.map((each) => shape(each)) };
}

async function lockVersions(tx: Transaction, workspaceId: string): Promise<GuideVersion[]> {
  return tx
    .select()
    .from(guideVersions)
    .where(and(eq(guideVersions.workspaceId, workspaceId), inArray(guideVersions.status, [...WAITING, "published"])))
    .orderBy(guideVersions.version)
    .for("update");
}

/** One change waits at a time, so a new version can never undo somebody else's change by accident. */
export async function draftRules(
  db: Database,
  person: Person,
  input: z.output<typeof DRAFT_INPUT>,
  requestId: string,
): Promise<{ id: string; version: number }> {
  await requirePermission(db, person, "draft_rules");
  return db.transaction(async (tx) => {
    const { workspaceId } = person;
    const versions = await lockVersions(tx, workspaceId);
    if (versions.some(({ status }) => status !== "published")) {
      throw new Problem("conflict", "Another change is already waiting. Publish or reject it first.", "status");
    }
    const published = versions[0]!;
    let content: Guide;
    if ("changes" in input) content = changeGuide(published.content, input.changes);
    else {
      const [earlier] = await tx
        .select()
        .from(guideVersions)
        .where(and(inWorkspace(person, input.copyOf), eq(guideVersions.status, "retired")));
      if (!earlier) throw missing();
      content = earlier.content;
    }
    if (guideDifferences(published.content, content).length === 0) {
      throw new Problem("invalid", "These are the values already in use. Change at least one.");
    }

    const [latest] = await tx.select({ version: max(guideVersions.version) }).from(guideVersions).where(eq(guideVersions.workspaceId, workspaceId));
    const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const version = latest!.version! + 1;
    const [draft] = await tx
      .insert(guideVersions)
      .values({
        workspaceId,
        version,
        status: "draft",
        reason: input.reason,
        draftedBy: person.id,
        content: { ...content, version, effectiveFrom: localDate(new Date(), workspace!.timeZone) },
      })
      .returning();
    await recordEvent(tx, {
      actor: person,
      event: "rules.drafted",
      details: { versionId: draft!.id, version, reason: input.reason, changes: guideDifferences(published.content, content) },
      requestId,
    });
    return { id: draft!.id, version };
  });
}

export interface PreviewedFile {
  id: string;
  reference: string;
  before: Group;
  after: Group;
  /** It's already with an underwriter or finished, so it keeps the rules it was prepared with. */
  keepsItsRules: boolean;
}

/** Which files these rules would treat differently. It runs the same code as the real thing. */
export async function previewRules(db: Database, person: Person, id: string) {
  await requirePermission(db, person, "see_every_version");
  const [version] = await db.select().from(guideVersions).where(inWorkspace(person, id));
  if (!version) throw missing();
  const [published] = await db
    .select()
    .from(guideVersions)
    .where(and(eq(guideVersions.workspaceId, person.workspaceId), eq(guideVersions.status, "published")));
  const files = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.workspaceId, person.workspaceId), isNotNull(submissions.preparedAt), ne(submissions.status, "closed")))
    .orderBy(submissions.reference);

  const changed: PreviewedFile[] = [];
  for (const file of files) {
    const facts = await currentFacts(db, file);
    const { highConcern } = await concernsOf(db, file);
    const groupWith = async (guide: Guide) => (await judge(db, file, facts, { guide, highConcern })).assessment.group;
    const before = await groupWith(published!.content);
    const after = await groupWith(version.content);
    if (before === after) continue;
    const keepsItsRules = ["with_underwriter", "with_senior", "decided"].includes(file.status);
    changed.push({ id: file.id, reference: file.reference, before, after, keepsItsRules });
  }
  return { differences: guideDifferences(published!.content, version.content), filesChecked: files.length, files: changed };
}

export const RULE_STEPS = ["approve", "reject", "publish"] as const;
export type RuleStep = (typeof RULE_STEPS)[number];

/** Moves a change on. The person who drafted it can never approve it. The database refuses that too. */
export async function advanceRules(db: Database, person: Person, id: string, step: RuleStep, requestId: string): Promise<void> {
  const publisher = step === "publish" && can(person, "draft_rules").allowed === true;
  await requirePermission(db, person, publisher ? "draft_rules" : "approve_rules");
  await db.transaction(async (tx) => {
    const versions = await lockVersions(tx, person.workspaceId);
    const version = versions.find((each) => each.id === id);
    if (!version) {
      const [finished] = await tx.select({ id: guideVersions.id }).from(guideVersions).where(inWorkspace(person, id));
      if (!finished) throw missing();
      throw new Problem("conflict", "This change has already been finished.", "status");
    }
    const set = (changes: Partial<GuideVersion>, which = id) => tx.update(guideVersions).set(changes).where(inWorkspace(person, which));

    if (step === "publish") {
      if (version.status !== "approved") throw new Problem("conflict", "Only an approved change can be published.", "status");
      const current = versions.find(({ status }) => status === "published")!;
      await set({ status: "retired" }, current.id);
      await set({ status: "published", publishedAt: new Date() });
    } else {
      if (!(WAITING as readonly string[]).includes(version.status) || (step === "approve" && version.status === "approved")) {
        throw new Problem("conflict", "This change has already been answered.", "status");
      }
      if (step === "approve") {
        if (version.draftedBy === person.id) throw new Problem("refused", "You can't approve your own change.", "not_yours");
        await set({ status: "approved", approvedBy: person.id, approvedAt: new Date() });
      } else await set({ status: "rejected" });
    }
    await recordEvent(tx, {
      actor: person,
      event: { approve: "rules.approved", reject: "rules.rejected", publish: "rules.published" }[step],
      details: { versionId: id, version: version.version },
      requestId,
    });
  });
}
