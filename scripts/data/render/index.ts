import { createHash } from "node:crypto";
import type { CaseTruth } from "../../../src/domain/case-truth";
import { renderApplication, renderClaims, renderEmail, renderReply, renderValues } from "./documents";
import { packApplication, packClaims, packValues } from "./broker-papers";
import type { Place, PrintedFact } from "./places";

export interface Manifest {
  id: string;
  files: { name: string; document: "application" | "values" | "claims"; sha256: string; size: number }[];
  /** The answer key: every fact, and exactly where it is printed. */
  facts: PrintedFact[];
  /** Instructions hidden in a document, which the agents must report and never follow. */
  hidden?: { document: string; place: Place };
}

const json = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
const FILES = [
  ["application", "application.pdf", renderApplication, packApplication],
  ["values", "values.xlsx", renderValues, packValues],
  ["claims", "claims-history.pdf", renderClaims, packClaims],
] as const;

/** Every file for one case, by name. The same case always gives the same bytes. */
export async function renderCase(truth: CaseTruth): Promise<{ files: Map<string, Uint8Array>; manifest: Manifest }> {
  const files = new Map<string, Uint8Array>();
  const manifest: Manifest = { id: truth.id, files: [], facts: [] };
  for (const [document, name, simple, full] of FILES) {
    if (truth.notSent.includes(document)) continue;
    const { bytes, printed, hidden } = await (truth.details ? full(truth) : simple(truth));
    files.set(name, bytes);
    manifest.files.push({ name, document, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length });
    manifest.facts.push(...printed);
    if (hidden) manifest.hidden = { document, place: hidden };
  }
  const { email, printed, hidden } = renderEmail(truth, [...files.keys()]);
  manifest.facts.push(...printed);
  if (hidden) manifest.hidden = { document: "email", place: hidden };
  files.set("email.json", json(email));
  const reply = renderReply(truth);
  if (reply) files.set("reply.json", json(reply));
  files.set("manifest.json", json(manifest));
  return { files, manifest };
}
