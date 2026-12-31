import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { type Fact, openFacts } from "@/domain/facts";
import type { Assessment } from "@/domain/grouping";
import { missingDetails } from "@/domain/missing-details";
import { type Draft, draftQuery, questionsFor } from "@/domain/query";
import type { RuleResult } from "@/domain/rules";
import type { Queryable, Transaction } from "@/server/database/client";
import { approvals, type EmailKind, emails, users } from "@/server/database/schema";
import type { Mailer } from "@/server/mail";
import { Problem } from "@/server/problems";
import { referenceData } from "@/server/workspaces/reference-data";
import type { ActionContext, Submission } from "./change";
import { numberedDocuments, writtenOn } from "./material";

export type SentKind = Extract<EmailKind, "query" | "reminder" | "complete" | "referred" | "decision">;

export interface Letter {
  /** The saved draft being sent, if there is one. */
  emailId?: string;
  subject: string;
  text: string;
}

const OUR_NAME = "Tarnfield Commercial Insurance";
const OUR_ADDRESS = "submissions@tarnfield.example.com";

/** An unsent email in the same thread as the broker's latest one. */
async function newDraft(tx: Transaction, { workspaceId, id: submissionId }: Submission) {
  const [latest] = await tx
    .select({ messageId: emails.messageId })
    .from(emails)
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.submissionId, submissionId), eq(emails.status, "received")))
    .orderBy(desc(emails.at))
    .limit(1);
  return {
    workspaceId,
    submissionId,
    status: "draft" as const,
    messageId: `<${randomUUID()}@tarnfield.example.com>`,
    inReplyTo: latest?.messageId ?? null,
    fromName: OUR_NAME,
    fromEmail: OUR_ADDRESS,
  };
}

export interface QueryTask {
  /** What to ask, one complete question or request each. */
  items: string[];
  contact: string;
  insured: string;
  signedBy: string;
}

/**
 * What's still missing from the broker, in words. The rules and the list of report details choose it,
 * and no agent can change it. Smaller details go in the same email, but they never hold a file.
 */
export async function queryItems(
  db: Queryable,
  file: Submission,
  facts: readonly Fact[],
  results: readonly RuleResult[],
  { group, next, questions }: Assessment,
  historyYears: number,
): Promise<QueryTask> {
  const { workspaceId } = file;
  const [assistant] = file.assistantId
    ? await db.select({ name: users.name }).from(users).where(and(eq(users.workspaceId, workspaceId), eq(users.id, file.assistantId)))
    : [];
  const documents = await numberedDocuments(db, file);
  const essential =
    next === "ask_broker"
      ? questionsFor({
          facts,
          questions: [...new Set([...questions, ...results.filter(({ outcome }) => outcome === "missing")])],
          documents: documents
            .filter(({ replaced }) => !replaced)
            .map(({ number, name, problem }) => ({ number, name, ...(problem ? { problem: problem.text } : {}) })),
          historyYears,
          asOf: (await writtenOn(db, workspaceId))(file),
        })
      : [];
  // Nobody chases a broker about a file that's likely to be declined.
  const worthAsking = next !== "compliance_hold" && group !== "likely_decline";
  const smaller = worthAsking ? missingDetails(facts, referenceData().reportDetails).map(({ ask }) => ask) : [];
  return {
    items: [...essential, ...smaller],
    contact: file.brokerContact,
    insured: String(openFacts(facts).observed("insured.name")[0] ?? "your submission"),
    signedBy: assistant?.name ?? "The submissions team",
  };
}

/** The Drafter's email, and the list it was written for. */
export interface SavedLetter {
  items: readonly string[];
  draft: Draft;
}

/** Keeps one unsent question to the broker in step with what's still missing. A person sends it. */
export async function saveQueryDraft(
  tx: Transaction,
  file: Submission,
  facts: readonly Fact[],
  results: readonly RuleResult[],
  assessment: Assessment,
  historyYears: number,
  letter?: SavedLetter,
): Promise<void> {
  const { workspaceId, id: submissionId } = file;
  const unsent = and(
    eq(emails.workspaceId, workspaceId),
    eq(emails.submissionId, submissionId),
    eq(emails.kind, "query"),
    eq(emails.status, "draft"),
  );
  const task = await queryItems(tx, file, facts, results, assessment, historyYears);
  // An email about an older list could ask for something the broker already sent.
  const asked = letter && JSON.stringify(letter.items) === JSON.stringify(task.items) ? letter.draft : undefined;
  const draft = asked ?? draftQuery(task.items, task);
  await tx
    .delete(approvals)
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.status, "waiting"),
        inArray(approvals.emailId, tx.select({ id: emails.id }).from(emails).where(unsent)),
      ),
    );
  if (!draft) {
    await tx.delete(emails).where(unsent);
    return;
  }
  let [email] = await tx.update(emails).set(draft).where(unsent).returning({ id: emails.id });
  [email] = email
    ? [email]
    : await tx
        .insert(emails)
        .values({ ...(await newDraft(tx, file)), ...draft, toEmail: file.brokerEmail, kind: "query" })
        .returning({ id: emails.id });
  if (asked) await tx.insert(approvals).values({ workspaceId, submissionId, requestedBy: "drafter", action: "send_email", emailId: email!.id });
}

/**
 * Sends one email to the broker who sent the file, and nobody else. If it can't be sent, the
 * draft stays on the file as "failed" and can be sent again. The caller records what happened.
 */
export async function sendToBroker(
  { tx, file, person }: Pick<ActionContext, "tx" | "file" | "person">,
  mailer: Mailer,
  kind: SentKind,
  letter: Letter,
  decisionId?: string,
): Promise<{ delivered: boolean; details: { emailId: string; kind: SentKind; to: string } }> {
  const { workspaceId, id: submissionId } = file;
  // Our reference is in every subject, so a reply finds its file even without the thread.
  const subject = letter.subject.includes(file.reference) ? letter.subject : `${letter.subject} [${file.reference}]`;
  const content = { subject, text: letter.text, toEmail: file.brokerEmail, sentBy: person.id, decisionId: decisionId ?? null };

  let email: typeof emails.$inferSelect | undefined;
  if (letter.emailId) {
    [email] = await tx
      .update(emails)
      .set({ ...content, kind })
      .where(
        and(
          eq(emails.workspaceId, workspaceId),
          eq(emails.submissionId, submissionId),
          eq(emails.id, letter.emailId),
          inArray(emails.status, ["draft", "failed"]),
        ),
      )
      .returning();
    if (!email) throw new Problem("conflict", "This email has already been sent.");
    // An agent asked for this. Sending it is the person's approval.
    await tx
      .update(approvals)
      .set({ status: "approved", resolvedBy: person.id, resolvedAt: new Date() })
      .where(and(eq(approvals.workspaceId, workspaceId), eq(approvals.emailId, email.id), eq(approvals.status, "waiting")));
  } else {
    [email] = await tx
      .insert(emails)
      .values({ ...(await newDraft(tx, file)), ...content, kind })
      .returning();
  }

  const { id, messageId, inReplyTo, toEmail: to, text } = email!;
  const delivered = await mailer.deliver({ id, to, subject, text, messageId, inReplyTo }).then(
    () => true,
    () => false,
  );
  await tx
    .update(emails)
    .set({ status: delivered ? "sent" : "failed", at: new Date() })
    .where(and(eq(emails.workspaceId, workspaceId), eq(emails.id, id)));
  return { delivered, details: { emailId: id, kind, to } };
}

export const outcomeEvent = (delivered: boolean) => (delivered ? "email.sent" : "email.failed");
