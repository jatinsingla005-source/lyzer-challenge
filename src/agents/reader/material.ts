import type { ParsedLine } from "@/parser/types";
import { type Masked, maskClaimants } from "./masking";

export interface SourceDocument {
  /** Its number in the submission. It becomes "D2" in every source. */
  number: number;
  name: string;
  lines: ParsedLine[];
  notes: string[];
}
export interface SourceMessage {
  text: string;
  subject?: string;
  receivedOn: string;
  /** True for a phone note, or an email that came after our question. Its answers settle things. */
  answer: boolean;
}
export interface Material {
  documents: SourceDocument[];
  emails: SourceMessage[];
  /** What the assistant wrote down after a call. */
  notes: SourceMessage[];
  /** What we asked the broker. Shown for context, and never a source. */
  questions: string[];
}

export interface Prepared {
  /** What the model reads. Claimant names are already masked. */
  text: string;
  /** Every line that can be cited, by its full ID. */
  lines: Map<string, ParsedLine>;
  answers: Set<string>;
  masked: Masked;
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** Splits a message into lines, always the same way, so a source ID keeps its meaning. */
export function messageLines({ subject, text }: Pick<SourceMessage, "subject" | "text">): ParsedLine[] {
  const own = text.split(/\r?\n/);
  // What comes after this is a copy of an earlier email, which would repeat old answers.
  const quoted = own.findIndex((line) => /^on .+ wrote:$/i.test(line.trim()) || /^-+ ?original message ?-+$/i.test(line.trim()));
  return [...(subject === undefined ? [] : [`Subject: ${subject}`]), ...(quoted < 0 ? own : own.slice(0, quoted))]
    .map(tidy)
    .filter((line) => line && !line.startsWith(">"))
    .map((line, index) => ({ line: `L${index + 1}`, text: line }));
}

function show({ id, lines }: { id: string; lines: ParsedLine[] }): string[] {
  const rows = new Map<string, string[]>();
  for (const { line, text, parts } of lines) {
    const place = /^(S\d+)-([A-Z]+)(\d+)$/.exec(line);
    if (!place) rows.set(line, [`${id}-${line}: ${parts ? parts.map((part) => part.text).join(" | ") : text}`]);
    else {
      const row = `${id}-${place[1]} row ${place[3]}`;
      rows.set(row, [...(rows.get(row) ?? [`${row}:`]), `[${place[2]}${place[3]}] ${text}`]);
    }
  }
  return [...rows.values()].map((row) => row.join(" "));
}

export function prepareMaterial({ documents, emails, notes, questions }: Material): Prepared {
  const masked = maskClaimants([
    ...documents.map(({ number, lines }) => ({ id: `D${number}`, lines })),
    ...emails.map((email, index) => ({ id: `E${index + 1}`, lines: messageLines(email) })),
    ...notes.map((note, index) => ({ id: `N${index + 1}`, lines: messageLines(note) })),
  ]);
  const byId = new Map(masked.texts.map((text) => [text.id, text]));
  const sections = [
    ...documents.flatMap(({ number, name, notes: remarks }) => {
      const sheets = [...new Set(byId.get(`D${number}`)!.lines.flatMap(({ sheet, line }) => (sheet ? [`${line.split("-")[0]} is the sheet "${sheet}"`] : [])))];
      return [
        `<document id="D${number}" name="${masked.mask(name).replace(/["<>]/g, "")}">`,
        ...[...sheets, ...remarks].map((remark) => `(${masked.mask(remark)})`),
        ...show(byId.get(`D${number}`)!),
        "</document>",
      ];
    }),
    ...questions.map((question) => `<our_question>\n${masked.mask(question)}\n</our_question>`),
    ...emails.flatMap((email, index) => [
      `<broker_email id="E${index + 1}" received="${email.receivedOn}"${email.answer ? ' answers_our_question="true"' : ""}>`,
      ...show(byId.get(`E${index + 1}`)!),
      "</broker_email>",
    ]),
    ...notes.flatMap((note, index) => [
      `<phone_note id="N${index + 1}" written="${note.receivedOn}">`,
      ...show(byId.get(`N${index + 1}`)!),
      "</phone_note>",
    ]),
  ];
  const lines = new Map(masked.texts.flatMap(({ id, lines: all }) => all.map((line) => [`${id}-${line.line}`, line] as const)));
  return {
    text: sections.join("\n"),
    lines,
    answers: new Set([
      ...emails.flatMap(({ answer }, index) => (answer ? [`E${index + 1}`] : [])),
      ...notes.map((_, index) => `N${index + 1}`),
    ]),
    masked,
  };
}
