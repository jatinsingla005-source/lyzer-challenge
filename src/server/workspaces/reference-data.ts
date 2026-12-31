import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { guideSchema } from "@/domain/guide";
import { reportDetailsSchema } from "@/domain/missing-details";
import { brokerSchema, pastDecisionSchema, recentSubmissionSchema, sanctionsEntrySchema } from "@/domain/registers";

const read = (...file: string[]) => readFileSync(path.join(process.cwd(), "data", ...file), "utf8");
const readJson = <T>(schema: z.ZodType<T>, ...file: string[]): T => schema.parse(JSON.parse(read(...file)));

const load = () => ({
  guide: readJson(guideSchema, "guide", "appetite-v1.json"),
  reportDetails: readJson(reportDetailsSchema, "guide", "report-details-v1.json"),
  guidance: read("guidance", "guidance-v1.txt").trim(),
  brokers: readJson(z.array(brokerSchema), "registers", "brokers.json"),
  sanctions: readJson(z.array(sanctionsEntrySchema), "registers", "sanctions.json"),
  earlierSubmissions: readJson(z.array(recentSubmissionSchema), "registers", "earlier-submissions.json"),
  pastDecisions: readJson(z.array(pastDecisionSchema), "registers", "past-decisions.json"),
});

let loaded: ReturnType<typeof load> | undefined;

/** The invented data every new workspace starts with. Read once. */
export const referenceData = () => (loaded ??= load());

const sampleEmailSchema = z.strictObject({
  messageId: z.string().min(1),
  inReplyTo: z.string().optional(),
  from: z.strictObject({ name: z.string().min(1), email: z.email() }),
  to: z.email(),
  date: z.iso.datetime({ offset: true }),
  subject: z.string().min(1),
  text: z.string().min(1),
  attachments: z.array(z.string().regex(/^[a-z0-9-]+\.(pdf|xlsx)$/)),
});

const FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export interface Attachment {
  name: string;
  type: string;
  content: Buffer;
}

/** An email as it arrives, wherever it came from. */
export interface IncomingEmail {
  messageId: string;
  inReplyTo: string | null;
  from: { name: string; email: string };
  to: string;
  subject: string;
  text: string;
  at: Date;
  attachments: Attachment[];
}

export const SAMPLES = [
  "demo-01-lakefront",
  "demo-02-delmar",
  "demo-03-two-warehouses",
  "demo-04-orrin",
  "demo-05-benning",
  "demo-06-tolland",
  "demo-07-kessler",
  "demo-08-ridgeway",
] as const;
export type Sample = (typeof SAMPLES)[number];

/** One saved email with its attachments, from a folder of generated documents. */
export function savedEmail(folder: string, message: "email" | "reply" = "email"): IncomingEmail {
  const email = sampleEmailSchema.parse(JSON.parse(readFileSync(path.join(folder, `${message}.json`), "utf8")));
  return {
    ...email,
    inReplyTo: email.inReplyTo ?? null,
    at: new Date(email.date),
    attachments: email.attachments.map((name) => ({
      name,
      type: FILE_TYPES[path.extname(name)]!,
      content: readFileSync(path.join(folder, name)),
    })),
  };
}

/**
 * A demo email. It never reads `manifest.json`, which holds the answers the product is
 * tested against.
 */
export const sampleEmail = (sample: Sample, message: "email" | "reply" = "email") =>
  savedEmail(path.join(process.cwd(), "data", "generated", "demo", sample), message);
