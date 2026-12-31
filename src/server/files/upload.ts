import { and, desc, eq, gte, like } from "drizzle-orm";
import { z } from "zod";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { kindFromName, MAX_FILE_BYTES } from "@/parser/types";
import { recordEvent } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { emails } from "@/server/database/schema";
import { requirePermission } from "@/server/permission";
import { Problem, refusalProblem } from "@/server/problems";
import type { Attachment } from "@/server/workspaces/reference-data";
import { accessTo, lockFile } from "./change";
import { receiveEmail, type Received } from "./inbox";
import { UPLOADS_A_DAY } from "./limits";

const MAX_FILES = 10;
const MAX_TOTAL_BYTES = 25_000_000;
/** Base64 is a third larger than the files, and the email itself needs a little room. */
export const LARGEST_UPLOAD = Math.ceil((MAX_TOTAL_BYTES * 4) / 3) + 200_000;

const line = (missing: string, longest: number) => z.string().trim().min(1, missing).max(longest, `Use ${longest} characters or fewer.`);

export const UPLOAD_INPUT = z.strictObject({
  fromName: line("Enter the broker's name.", 200),
  fromEmail: z
    .email("Enter the broker's email address.")
    .max(200)
    .refine((address) => /[@.]example\.com$/i.test(address), "Use an address that ends in example.com, so nobody real is ever emailed."),
  subject: line("Enter the subject.", 300),
  text: line("Paste the text of the email.", 50_000),
  /** The file this email answers. Left out for a new submission. */
  replyTo: z.uuid().optional(),
  files: z
    .array(z.strictObject({ name: line("Every file needs a name.", 200), content: z.base64("A file couldn't be read. Choose it again.") }))
    .max(MAX_FILES, `Add up to ${MAX_FILES} files.`),
});
export type UploadInput = z.output<typeof UPLOAD_INPUT>;

function attachmentsFrom(files: UploadInput["files"]): Attachment[] {
  if (new Set(files.map(({ name }) => name.toLowerCase())).size < files.length) throw new Problem("invalid", "Two files have the same name. Rename one of them.");
  const attachments = files.map(({ name, content }) => {
    const type = kindFromName(name);
    if (!type) throw new Problem("invalid", `${name} can't be read. Use PDF, XLSX or TXT files.`);
    const bytes = Buffer.from(content, "base64");
    if (bytes.length > MAX_FILE_BYTES) throw new Problem("invalid", `${name} is larger than 10 MB.`);
    return { name, type, content: bytes };
  });
  if (attachments.reduce((total, { content }) => total + content.length, 0) > MAX_TOTAL_BYTES) {
    throw new Problem("invalid", "These files are larger than 25 MB together.");
  }
  return attachments;
}

/** An email the assistant pastes in. From here on it's treated like any email that arrives. */
export async function uploadEmail(db: Database, person: Person, input: UploadInput, requestId: string): Promise<Received> {
  await requirePermission(db, person, "upload_submission");
  const attachments = attachmentsFrom(input.files);
  const { workspaceId } = person;
  if (!input.replyTo && !attachments.length) throw new Problem("invalid", "Add at least one file. A submission needs its documents.");

  return db.transaction(async (tx) => {
    const uploaded = and(eq(emails.workspaceId, workspaceId), like(emails.messageId, "<upload-%"), gte(emails.createdAt, new Date(Date.now() - 86_400_000)));
    if ((await tx.$count(emails, uploaded)) >= UPLOADS_A_DAY) {
      throw new Problem("too_many", `This workspace can take ${UPLOADS_A_DAY} uploads a day. Try again tomorrow.`);
    }
    let inReplyTo: string | null = null;
    if (input.replyTo) {
      const file = await lockFile(tx, workspaceId, input.replyTo);
      const permission = can(person, "add_note", await accessTo(tx, file));
      if (permission.allowed === false) throw refusalProblem(permission);
      const [latest] = await tx
        .select({ messageId: emails.messageId })
        .from(emails)
        .where(and(eq(emails.workspaceId, workspaceId), eq(emails.submissionId, input.replyTo)))
        .orderBy(desc(emails.at))
        .limit(1);
      inReplyTo = latest?.messageId ?? null;
    }
    const received = await receiveEmail(tx, workspaceId, {
      messageId: `<upload-${requestId}@example.com>`,
      inReplyTo,
      from: { name: input.fromName, email: input.fromEmail },
      to: "submissions@tarnfield.example.com",
      subject: input.subject,
      text: input.text,
      at: new Date(),
      attachments,
    });
    if (received.result !== "repeat") {
      await recordEvent(tx, {
        actor: person,
        event: "email.uploaded",
        ...("submissionId" in received ? { submissionId: received.submissionId } : {}),
        details: { attachments: attachments.map(({ name }) => name) },
      });
    }
    return received;
  });
}
