import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Material, SourceMessage } from "@/agents/reader/material";
import type { IsoDate } from "@/domain/dates";
import { localDate } from "@/domain/working-time";
import type { ParsedLine } from "@/parser/types";
import type { Queryable } from "@/server/database/client";
import { documentLines, documents, emails, notes, workspaces } from "@/server/database/schema";
import type { Submission } from "./change";

/**
 * Gives every document a number in the order it arrived. Replaced copies keep theirs, so
 * "D2" means the same document for as long as the file exists.
 */
export async function numberedDocuments(db: Queryable, { workspaceId, id }: Pick<Submission, "workspaceId" | "id">) {
  const rows = await db
    .select({
      id: documents.id,
      name: documents.name,
      type: documents.type,
      replaced: sql<boolean>`${documents.replacedBy} is not null`,
      readAt: documents.readAt,
      problem: documents.problem,
      notes: documents.notes,
    })
    .from(documents)
    .where(and(eq(documents.workspaceId, workspaceId), eq(documents.submissionId, id)))
    .orderBy(asc(documents.createdAt), asc(documents.name), asc(documents.id));
  return rows.map((row, index) => ({ ...row, number: index + 1 }));
}

/**
 * "Today" for a file's rules: the day its broker wrote the email. It never moves, so a file doesn't
 * change group because time passed, or because the email reached us late.
 */
export async function writtenOn(db: Queryable, workspaceId: string): Promise<(file: Pick<Submission, "id" | "receivedAt">) => IsoDate> {
  const [workspace] = await db.select({ timeZone: workspaces.timeZone }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const first = await db
    .select({ submissionId: emails.submissionId, at: emails.at })
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.kind, "submission")));
  const dates = new Map(first.map(({ submissionId, at }) => [submissionId, at]));
  return ({ id, receivedAt }) => localDate(dates.get(id) ?? receivedAt, workspace!.timeZone);
}

/**
 * Everything the broker sent and everything the assistant wrote down, ready to be read. The Reader
 * never gets a replaced document, but a person can still look one up.
 */
export async function materialOf(db: Queryable, file: Submission, { withReplaced = false } = {}): Promise<Material> {
  const { workspaceId, id } = file;
  const [workspace] = await db.select({ timeZone: workspaces.timeZone }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const dayOf = (moment: Date) => localDate(moment, workspace!.timeZone);
  const all = await numberedDocuments(db, file);
  const readable = all.filter(({ replaced, readAt, problem }) => (withReplaced || !replaced) && readAt && !problem);
  const lines = readable.length
    ? await db
        .select()
        .from(documentLines)
        .where(
          and(
            eq(documentLines.workspaceId, workspaceId),
            inArray(
              documentLines.documentId,
              readable.map((document) => document.id),
            ),
          ),
        )
        .orderBy(asc(documentLines.position))
    : [];
  const linesOf = Map.groupBy(lines, ({ documentId }) => documentId);
  const toLine = ({ line, text, page, sheet, box, parts }: (typeof lines)[number]): ParsedLine => ({
    line,
    text,
    ...(page === null ? {} : { page }),
    ...(sheet === null ? {} : { sheet }),
    ...(box ? { box } : {}),
    ...(parts ? { parts } : {}),
  });

  const letters = await db
    .select()
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.submissionId, id), inArray(emails.status, ["received", "sent"])))
    .orderBy(asc(emails.createdAt), asc(emails.id));
  const queries = letters.filter(({ kind, status }) => kind === "query" && status === "sent");
  const asked = queries.map(({ at }) => at).sort((a, b) => a.getTime() - b.getTime())[0];
  const received = letters
    .filter(({ status }) => status === "received")
    .map((email): SourceMessage => ({
      subject: email.subject,
      text: email.text,
      receivedOn: dayOf(email.at),
      answer: asked !== undefined && email.createdAt > asked,
    }));
  const calls = await db
    .select()
    .from(notes)
    .where(and(eq(notes.workspaceId, workspaceId), eq(notes.submissionId, id), eq(notes.kind, "phone")))
    .orderBy(asc(notes.createdAt), asc(notes.id));
  const written = calls.map((note): SourceMessage => ({ text: note.text, receivedOn: dayOf(note.createdAt), answer: true }));
  const answered = written.length > 0 || received.some(({ answer }) => answer);
  return {
    documents: readable.map((document) => ({
      number: document.number,
      name: document.name,
      notes: document.notes,
      lines: (linesOf.get(document.id) ?? []).map(toLine),
    })),
    emails: received,
    notes: written,
    // A question only helps to understand an answer. Leaving it out until then keeps the input the same.
    questions: answered ? queries.map(({ text }) => text) : [],
  };
}
