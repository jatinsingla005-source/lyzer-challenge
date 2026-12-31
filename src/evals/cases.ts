import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { CaseTruth } from "@/domain/case-truth";
import { showValue } from "@/domain/labels";
import { type IncomingEmail, savedEmail } from "@/server/workspaces/reference-data";
import type { Places } from "./grade";

/** Only tests read the manifests. The product never sees them. */
const manifestSchema = z.object({
  files: z.array(z.object({ name: z.string(), document: z.string() })),
  facts: z.array(
    z.object({
      document: z.string(),
      key: z.string(),
      value: z.union([z.string(), z.number()]),
      place: z.object({ page: z.int().optional(), line: z.string().optional(), lines: z.array(z.string()).optional(), sheet: z.string().optional(), cell: z.string().optional() }),
    }),
  ),
});

export interface EvalCase {
  truth: CaseTruth;
  email: IncomingEmail;
  places: Places;
}

/** One test submission: the email as it arrives, the known answer, and where each fact is printed. */
export function evalCase(truth: CaseTruth): EvalCase {
  const folder = path.join(process.cwd(), "data", "generated", truth.set, truth.id);
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(folder, "manifest.json"), "utf8")));
  const fileName = (document: string) => manifest.files.find((file) => file.document === document)?.name ?? "The email";
  const places = new Map<string, string[]>();
  for (const { document, key, value, place } of manifest.facts) {
    const where = place.cell ? `${place.sheet}, cell ${place.cell}: ${showValue(key, value)}` : `${place.line ?? place.lines?.join(" ") ?? ""}`;
    places.set(key, [...(places.get(key) ?? []), `${fileName(document)}${place.page ? `, page ${place.page}` : ""}: ${where}`]);
  }
  return { truth, email: savedEmail(folder), places };
}
