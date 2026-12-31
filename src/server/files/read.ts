import { and, asc, desc, eq, inArray, isNotNull, isNull, max } from "drizzle-orm";
import { prepareMaterial } from "@/agents/reader/material";
import { openFacts } from "@/domain/facts";
import { gapsIn } from "@/domain/gaps";
import { missingDetails } from "@/domain/missing-details";
import { explainRule, type Guide } from "@/domain/guide";
import { daysBetween } from "@/domain/pace";
import type { Person } from "@/domain/people";
import { can, visibilityOf } from "@/domain/permissions";
import { shapeOf, similarCases } from "@/domain/similar-cases";
import { claimantNames, type FileRecord, type FileSummary, type FileView, maskAll, maskNames, queueFor, type Queue, type ReadingView, viewFor } from "@/domain/views";
import { isUrgent, localDate, workingDaysUntil } from "@/domain/working-time";
import { type AuditEvent, auditTrail, recordEvent } from "@/server/audit";
import type { Database, Queryable } from "@/server/database/client";
import {
  acknowledgements,
  agentRuns,
  agentSteps,
  auditEvents,
  decisions,
  documents,
  emails,
  fileOpenings,
  guideVersions,
  notes,
  recommendations,
  resolutions,
  submissions,
  users,
  workspaces,
} from "@/server/database/schema";
import { Problem, refusalProblem } from "@/server/problems";
import { referenceData } from "@/server/workspaces/reference-data";
import { accessTo, NO_FILE, recordRefusal, type Submission, toAccess } from "./change";
import { changesTo } from "./feedback";
import { materialOf, numberedDocuments, writtenOn } from "./material";
import { concernsOf, currentFacts, currentResults, guideFor, matchesFor, pastCasesFor } from "./preparation";
import { questionsBy, whyNoAsk } from "./questions";
import { hasSampleReply } from "./sample-reply";
import { mustConfirmSender } from "./sender";

async function namesIn(db: Queryable, workspaceId: string): Promise<(id: string | null) => string | null> {
  const people = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.workspaceId, workspaceId));
  const names = new Map(people.map(({ id, name }) => [id, name]));
  return (id) => (id && names.get(id)) || null;
}

async function timeZoneOf(db: Queryable, workspaceId: string): Promise<string> {
  const [workspace] = await db.select({ timeZone: workspaces.timeZone }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return workspace!.timeZone;
}

/** When a case reached us, and how long ago that is. */
function ageOf({ receivedAt }: Pick<Submission, "receivedAt">, timeZone: string, now = new Date()) {
  const receivedOn = localDate(receivedAt, timeZone);
  return { receivedOn, daysOpen: daysBetween(receivedOn, localDate(now, timeZone)) };
}

const assignedNames = (file: Submission, nameOf: (id: string | null) => string | null) => ({
  assistant: nameOf(file.assistantId),
  underwriter: nameOf(file.underwriterId),
  senior: nameOf(file.seniorId),
});

async function activityOf(db: Queryable, file: Submission): Promise<FileRecord["activity"]> {
  const steps = await db
    .select({
      id: agentSteps.id,
      agent: agentRuns.agent,
      title: agentSteps.title,
      at: agentSteps.createdAt,
      tool: agentSteps.tool,
      gate: agentSteps.gate,
      details: agentSteps.details,
      durationMs: agentSteps.durationMs,
      preparation: agentRuns.preparation,
    })
    .from(agentSteps)
    .innerJoin(agentRuns, and(eq(agentRuns.workspaceId, agentSteps.workspaceId), eq(agentRuns.id, agentSteps.runId)))
    .where(and(eq(agentRuns.workspaceId, file.workspaceId), eq(agentRuns.submissionId, file.id)))
    .orderBy(asc(agentRuns.startedAt), asc(agentSteps.position));
  return steps.map(({ id, agent, title, at, ...details }) => ({ id, agent, title, at: at.toISOString(), details }));
}

async function recommendationOf(db: Queryable, person: Person, file: Submission): Promise<FileRecord["recommendation"]> {
  const { latest } = await concernsOf(db, file);
  if (!latest) return null;
  const acknowledged = await db
    .select({ concernId: acknowledgements.concernId })
    .from(acknowledgements)
    .where(
      and(
        eq(acknowledgements.workspaceId, file.workspaceId),
        eq(acknowledgements.recommendationId, latest.id),
        eq(acknowledgements.acknowledgedBy, person.id),
      ),
    );
  const { id, finding, recommendation, condition, reasons, strengths, concerns, claimsPattern, disaster, checker } = latest;
  return { id, finding, recommendation, condition, reasons, strengths, concerns, claimsPattern, disaster, checker, acknowledged: acknowledged.map(({ concernId }) => concernId) };
}

/** Why the latest preparation failed, in words written for the assistant. */
async function problemOf(db: Queryable, file: Submission): Promise<string | null> {
  if (file.status !== "failed") return null;
  const [event] = await db
    .select({ details: auditEvents.details })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, file.workspaceId),
        eq(auditEvents.submissionId, file.id),
        eq(auditEvents.event, "file.preparation_failed"),
      ),
    )
    .orderBy(desc(auditEvents.position))
    .limit(1);
  return (event?.details as { problem?: string } | undefined)?.problem ?? null;
}

async function readingOf(db: Queryable, file: Submission): Promise<ReadingView | null> {
  const [run] = await db
    .select({ result: agentRuns.result, recordedAt: agentRuns.recordedAt })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.workspaceId, file.workspaceId),
        eq(agentRuns.submissionId, file.id),
        eq(agentRuns.agent, "reader"),
        eq(agentRuns.status, "finished"),
      ),
    )
    .orderBy(desc(agentRuns.startedAt))
    .limit(1);
  if (!run?.result) return null;
  const { unclear, instructions, businesses } = run.result as Omit<ReadingView, "recordedAt">;
  return { recordedAt: run.recordedAt?.toISOString() ?? null, unclear, instructions, businesses };
}

async function loadRecord(db: Queryable, person: Person, file: Submission): Promise<FileRecord> {
  const { workspaceId } = file;
  const nameOf = await namesIn(db, workspaceId);
  const [guide] = file.guideVersionId
    ? await db
        .select({ version: guideVersions.version })
        .from(guideVersions)
        .where(and(eq(guideVersions.workspaceId, workspaceId), eq(guideVersions.id, file.guideVersionId)))
    : [];
  const documentRows = await numberedDocuments(db, file);
  const emailRows = await db
    .select()
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.submissionId, file.id)))
    .orderBy(asc(emails.at));
  const noteRows = await db.select().from(notes).where(and(eq(notes.workspaceId, workspaceId), eq(notes.submissionId, file.id))).orderBy(asc(notes.createdAt));
  const settled = await db.select().from(resolutions).where(and(eq(resolutions.workspaceId, workspaceId), eq(resolutions.submissionId, file.id))).orderBy(asc(resolutions.createdAt));
  const allFacts = await currentFacts(db, file);
  const results = await currentResults(db, file);
  const rulebook = results.length ? await guideFor(db, file) : undefined;
  const timeZone = await timeZoneOf(db, workspaceId);
  const asOf = (await writtenOn(db, workspaceId))(file);
  // Numbered the same way as when the Reader saw them, so a source always leads to the right message.
  const inOrder = (rows: { id: string; createdAt: Date }[], letter: string) =>
    new Map(
      rows
        .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map(({ id }, index) => [id, `${letter}${index + 1}`]),
    );
  const emailSources = inOrder(emailRows.filter(({ status }) => status === "received"), "E");
  const noteSources = inOrder(noteRows.filter(({ kind }) => kind === "phone"), "N");
  const documentViews = documentRows.map(({ id, number, name, type, replaced, problem, notes: remarks }) => ({
    id,
    number,
    name,
    type,
    replaced,
    problem: problem?.text ?? null,
    notes: remarks,
  }));
  const decided = await db.select().from(decisions).where(and(eq(decisions.workspaceId, workspaceId), eq(decisions.submissionId, file.id))).orderBy(asc(decisions.version));

  return {
    id: file.id,
    version: file.version,
    reference: file.reference,
    access: await accessTo(db, file),
    people: assignedNames(file, nameOf),
    receivedAt: file.receivedAt.toISOString(),
    asOf,
    deadline: file.deadline,
    urgent: isUrgent(file, new Date(), timeZone),
    ...ageOf(file, timeZone),
    insuredName: file.insuredName,
    brokerFirm: file.brokerFirm,
    brokerContact: file.brokerContact,
    brokerEmail: file.brokerEmail,
    confirmSender: await mustConfirmSender(db, file),
    coverStart: file.coverStart,
    group: file.group,
    guideVersion: guide?.version ?? null,
    byHand: file.byHand,
    problem: await problemOf(db, file),
    facts: allFacts,
    missing: missingDetails(allFacts, referenceData().reportDetails),
    gaps: gapsIn({ facts: allFacts, rules: results, documents: documentViews, asOf }),
    rules: results.map((result) => ({
      ...result,
      title: rulebook!.rules[result.ruleId].title,
      explanation: explainRule(rulebook!, result.ruleId),
    })),
    heldFor: file.status === "compliance_hold" ? matchesFor(file, allFacts) : [],
    reading: await readingOf(db, file),
    documents: documentViews,
    emails: emailRows.map(({ id, kind, status, fromName, subject, text, at, decisionId }) => ({
      id,
      source: emailSources.get(id) ?? null,
      kind,
      status,
      from: fromName,
      subject,
      text,
      at: at.toISOString(),
      decisionId,
    })),
    sampleReply: await hasSampleReply(db, file),
    notes: noteRows.map(({ id, kind, text, writtenBy, createdAt }) => ({
      id,
      source: noteSources.get(id) ?? null,
      kind,
      text,
      by: nameOf(writtenBy) ?? "",
      at: createdAt.toISOString(),
    })),
    resolutions: settled.map(({ factKey, value, source, reason, settledBy, createdAt }) => ({
      factKey,
      value,
      source,
      reason,
      by: nameOf(settledBy),
      at: createdAt.toISOString(),
    })),
    decisions: decided.map(({ id, version, kind, reason, conditions, decidedBy, decidedAt, replacedAt, differsFromAgent }) => ({
      id,
      version,
      kind,
      reason,
      conditions,
      by: nameOf(decidedBy) ?? "",
      at: decidedAt.toISOString(),
      current: replacedAt === null,
      differsFromAgent,
    })),
    recommendation: await recommendationOf(db, person, file),
    changes: await changesTo(db, file),
    questions: await questionsBy(db, person, file),
    whyNoAsk: await whyNoAsk(db, workspaceId),
    // A file's own earlier decision isn't a past case for itself.
    similarCases: similarCases(
      shapeOf(openFacts(allFacts)),
      (await pastCasesFor(db, workspaceId)).filter(({ label }) => !label.startsWith(`${file.reference}-`)),
    ),
    activity: await activityOf(db, file),
    policy: file.policyState,
    closedReason: file.closedReason,
  };
}

async function findFile(db: Queryable, workspaceId: string, id: string): Promise<Submission> {
  const [file] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, id)));
  if (!file) throw new Problem("hidden", NO_FILE, "hidden");
  return file;
}

/** One file, shaped for the person asking. A file they can't see looks the same as one that doesn't exist. */
export async function readFile(db: Database, person: Person, id: string): Promise<FileView> {
  // One snapshot, so the parts of the page always belong to the same version of the file.
  return db.transaction(
    async (tx) => {
      const view = viewFor(person, await loadRecord(tx, person, await findFile(tx, person.workspaceId, id)));
      if (!view) throw new Problem("hidden", NO_FILE, "hidden");
      return view;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** What the agents recommended for each file's current round, by file. Only the last revision counts. */
async function recommendedFor(db: Queryable, workspaceId: string) {
  const rows = await db
    .select({ submissionId: recommendations.submissionId, recommendation: recommendations.recommendation })
    .from(recommendations)
    .innerJoin(submissions, and(eq(submissions.id, recommendations.submissionId), eq(submissions.preparation, recommendations.preparation)))
    .where(eq(recommendations.workspaceId, workspaceId))
    .orderBy(asc(recommendations.revision));
  return new Map(rows.map(({ submissionId, recommendation }) => [submissionId, recommendation]));
}

/** When the broker last wrote about each file. */
async function lastHeard(db: Queryable, workspaceId: string) {
  const rows = await db
    .select({ submissionId: emails.submissionId, at: max(emails.createdAt) })
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.status, "received"), isNotNull(emails.submissionId)))
    .groupBy(emails.submissionId);
  return new Map(rows.map(({ submissionId, at }) => [submissionId, at]));
}

/** When we last wrote to each broker with a question or a reminder. */
async function lastAsked(db: Queryable, workspaceId: string) {
  const rows = await db
    .select({ submissionId: emails.submissionId, at: max(emails.createdAt) })
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.status, "sent"), inArray(emails.kind, ["query", "reminder"])))
    .groupBy(emails.submissionId);
  return new Map(rows.map(({ submissionId, at }) => [submissionId, at]));
}

/** When an underwriter last sent each file back with a question. */
async function lastSentBack(db: Queryable, workspaceId: string) {
  const rows = await db
    .select({ submissionId: auditEvents.submissionId, at: max(auditEvents.at) })
    .from(auditEvents)
    .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.event, "file.more_requested")))
    .groupBy(auditEvents.submissionId);
  return new Map(rows.map(({ submissionId, at }) => [submissionId, at]));
}

/** When someone last wrote down a phone call about each file. */
async function lastPhoned(db: Queryable, workspaceId: string) {
  const rows = await db
    .select({ submissionId: notes.submissionId, at: max(notes.createdAt) })
    .from(notes)
    .where(and(eq(notes.workspaceId, workspaceId), eq(notes.kind, "phone")))
    .groupBy(notes.submissionId);
  return new Map(rows.map(({ submissionId, at }) => [submissionId, at]));
}

/** Who the assistant should answer about each file, if anyone. */
async function newsIn(db: Queryable, workspaceId: string, heard: Awaited<ReturnType<typeof lastHeard>>) {
  const [asked, sentBack, phoned] = [await lastAsked(db, workspaceId), await lastSentBack(db, workspaceId), await lastPhoned(db, workspaceId)];
  return ({ id, status, sentAt }: Submission): FileSummary["news"] => {
    if (status !== "needs_information" && status !== "ready_to_send") return null;
    const time = (at: Date | null | undefined) => at?.getTime() ?? 0;
    const wrote = time(heard.get(id));
    if (status === "needs_information" && time(sentBack.get(id)) > Math.max(wrote, time(phoned.get(id)))) return "asked";
    return asked.has(id) && wrote > Math.max(time(asked.get(id)), time(sentAt)) ? "replied" : null;
  };
}

/** The list only shows this many, and each takes a few queries. */
const GAPS_IN_LIST = 5;

/** The first missing detail of the files that have been open longest, for the person who chases them. */
async function firstGaps(db: Queryable, person: Person, files: readonly Submission[]) {
  const found = new Map<string, string>();
  if (person.role !== "assistant") return found;
  for (const file of files.filter(({ status }) => status === "needs_information").slice(0, GAPS_IN_LIST)) {
    const known = await currentFacts(db, file);
    const papers = (await numberedDocuments(db, file)).map(({ problem, replaced }) => ({ problem: problem?.text ?? null, replaced }));
    const [gap] = gapsIn({ facts: known, rules: await currentResults(db, file), documents: papers, asOf: (await writtenOn(db, file.workspaceId))(file) });
    if (gap) found.set(file.id, maskNames(gap.text, claimantNames(known)));
  }
  return found;
}

/** The rulebooks these files were prepared with. A file keeps its own when the rules change. */
async function guidesFor(db: Queryable, workspaceId: string, files: readonly Submission[]) {
  const used = [...new Set(files.flatMap(({ guideVersionId }) => guideVersionId ?? []))];
  if (!used.length) return new Map<string, Guide>();
  const rows = await db
    .select({ id: guideVersions.id, content: guideVersions.content })
    .from(guideVersions)
    .where(and(eq(guideVersions.workspaceId, workspaceId), inArray(guideVersions.id, used)));
  return new Map(rows.map(({ id, content }) => [id, content]));
}

/** Every file this person may see, the longest open first. */
export async function listFiles(db: Database, person: Person): Promise<Queue> {
  const { workspaceId } = person;
  return db.transaction(
    async (tx) => {
      const files = await tx
        .select()
        .from(submissions)
        .where(eq(submissions.workspaceId, workspaceId))
        .orderBy(asc(submissions.receivedAt), asc(submissions.reference));
      const nameOf = await namesIn(tx, workspaceId);
      const timeZone = await timeZoneOf(tx, workspaceId);
      const decided = await tx
        .select({
          id: decisions.id,
          submissionId: decisions.submissionId,
          decidedBy: decisions.decidedBy,
          kind: decisions.kind,
          decidedAt: decisions.decidedAt,
        })
        .from(decisions)
        .where(and(eq(decisions.workspaceId, workspaceId), isNull(decisions.replacedAt)));
      const told = await tx
        .select({ decisionId: emails.decisionId, at: emails.at })
        .from(emails)
        .where(and(eq(emails.workspaceId, workspaceId), eq(emails.status, "sent"), isNotNull(emails.decisionId)));
      const openings = await tx
        .select({ submissionId: fileOpenings.submissionId, openedAt: fileOpenings.openedAt })
        .from(fileOpenings)
        .where(and(eq(fileOpenings.workspaceId, workspaceId), eq(fileOpenings.personId, person.id)));
      const decisionOf = new Map(decided.map((decision) => [decision.submissionId, decision]));
      const replied = new Map(told.map(({ decisionId, at }) => [decisionId, at]));
      const openedAt = new Map(openings.map((opening) => [opening.submissionId, opening.openedAt]));
      const recommended = await recommendedFor(tx, workspaceId);
      const heard = await lastHeard(tx, workspaceId);
      const newsOf = await newsIn(tx, workspaceId, heard);
      const gaps = await firstGaps(tx, person, files);
      const guides = await guidesFor(tx, workspaceId, files);
      const now = new Date();
      const today = localDate(now, timeZone);

      const summaries = files.map((file): FileSummary => {
        const decision = decisionOf.get(file.id);
        const opened = openedAt.get(file.id);
        const wrote = heard.get(file.id);
        const rulebook = file.guideVersionId ? guides.get(file.guideVersionId) : undefined;
        return {
          id: file.id,
          reference: file.reference,
          access: toAccess(file, decision?.decidedBy ?? null, replied.has(decision?.id ?? null) && decision !== undefined),
          people: assignedNames(file, nameOf),
          insuredName: file.insuredName,
          brokerFirm: file.brokerFirm,
          receivedAt: file.receivedAt.toISOString(),
          ...ageOf(file, timeZone, now),
          waitingDays: workingDaysUntil(localDate(file.statusSince, timeZone), today),
          group: file.group,
          isNew: !opened || opened < file.statusSince,
          policy: file.policyState,
          closedReason: file.closedReason,
          standsOut: rulebook ? file.failedRules.map((ruleId) => rulebook.rules[ruleId].title) : [],
          recommends: recommended.get(file.id) ?? null,
          decision: decision?.kind ?? null,
          decidedBy: nameOf(decision?.decidedBy ?? null),
          decidedAt: decision?.decidedAt.toISOString() ?? null,
          repliedAt: (decision && replied.get(decision.id)?.toISOString()) ?? null,
          newMessage: Boolean(decision && wrote && wrote > decision.decidedAt && (!opened || opened < wrote)),
          news: newsOf(file),
          firstGap: gaps.get(file.id) ?? null,
        };
      });
      return queueFor(person, summaries);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export interface SourceView {
  title: string;
  /** The document to download, for the people who may open originals. */
  documentId: string | null;
  /** Page or sheet names, with the lines in reading order. Cells of one spreadsheet row share a row. */
  lines: { id: string; place: string | null; row: string; text: string }[];
}

/** The text behind a fact, with claimant names masked. `source` is "D2", "E1" or "N1". */
export async function readSource(db: Database, person: Person, id: string, source: string): Promise<SourceView> {
  const missing = () => new Problem("hidden", "This source doesn't exist, or you don't have access to it.", "hidden");
  const file = await findFile(db, person.workspaceId, id);
  const access = await accessTo(db, file);
  if (visibilityOf(person, access) !== "full") throw missing();
  const { lines } = prepareMaterial(await materialOf(db, file, { withReplaced: true }));
  const found = [...lines].filter(([lineId]) => lineId.startsWith(`${source}-`));
  if (!/^[DEN]\d+$/.test(source) || !found.length) throw missing();
  const document = source.startsWith("D") ? (await numberedDocuments(db, file)).find(({ number }) => `D${number}` === source) : undefined;
  const names = claimantNames(await currentFacts(db, file));
  return maskAll(
    {
      title: document?.name ?? (source.startsWith("E") ? "Email from the broker" : "Phone note"),
      documentId: document && can(person, "open_original", access).allowed === true ? document.id : null,
      lines: found.map(([lineId, { line, text, page, sheet }]) => ({
        id: lineId,
        place: sheet ? `Sheet: ${sheet}` : page ? `Page ${page}` : null,
        row: sheet ? line.replace(/-[A-Z]+(\d+)$/, "-$1") : line,
        text,
      })),
    },
    names,
  );
}

/**
 * The original file, as the broker sent it. It can hold claimant names that are masked elsewhere,
 * so it follows the same rule as showing them: only the people assigned, and it's recorded.
 */
export async function readDocument(db: Database, person: Person, documentId: string) {
  const [document] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.workspaceId, person.workspaceId), eq(documents.id, documentId), isNotNull(documents.submissionId)));
  const missing = () => new Problem("hidden", "This document doesn't exist, or you don't have access to it.", "hidden");
  if (!document) throw missing();
  const submissionId = document.submissionId!;
  const permission = can(person, "open_original", await accessTo(db, await findFile(db, person.workspaceId, submissionId)));
  if (permission.allowed === false) {
    await recordRefusal(db, person, "open_original", submissionId, permission.why);
    throw permission.why === "hidden" ? missing() : refusalProblem(permission);
  }
  await db.transaction((tx) =>
    recordEvent(tx, { actor: person, event: "document.opened", submissionId, details: { documentId, name: document.name } }),
  );
  return document;
}

export type AuditLine = Pick<AuditEvent, "position" | "event" | "actorKind" | "actorName" | "details" | "hash"> & { at: string };

/** A file's audit record. Exporting it is a separate permission, and is itself recorded. */
export async function readAudit(
  db: Database,
  person: Person,
  id: string,
  action: "read_audit" | "export_audit" = "read_audit",
): Promise<AuditLine[]> {
  const file = await findFile(db, person.workspaceId, id);
  const permission = can(person, action, await accessTo(db, file));
  if (permission.allowed === false) {
    await recordRefusal(db, person, action, id, permission.why);
    throw refusalProblem(permission);
  }
  if (action === "export_audit") {
    await db.transaction((tx) => recordEvent(tx, { actor: person, event: "audit.exported", submissionId: id }));
  }
  const names = claimantNames(await currentFacts(db, file));
  const events = await auditTrail(db, person.workspaceId, id);
  return events.map(({ position, at, event, actorKind, actorName, details, hash }) => ({
    position,
    at: at.toISOString(),
    event,
    actorKind,
    actorName,
    details: maskAll(details, names),
    hash,
  }));
}

