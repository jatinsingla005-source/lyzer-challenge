import ExcelJS from "exceljs";
import { unzipSync, zipSync } from "fflate";
import type { CaseTruth } from "../../../src/domain/case-truth";
import type { FactValue } from "../../../src/domain/facts";
import { formatDate } from "../../../src/domain/dates";
import { type Layout, LAYOUTS } from "./layouts";
import { type Cell, Paper } from "./pdf";
import { Ledger, type Place, type PrintedFact } from "./places";

export interface Rendered {
  bytes: Uint8Array;
  printed: PrintedFact[];
  hidden?: Place;
}

export const made = (truth: CaseTruth) => new Date(truth.receivedAt);

function layoutOf({ id, layout }: CaseTruth): Layout {
  if (layout === "D" || layout === "E") throw new Error(`${id} uses full broker papers, not a simple layout.`);
  return LAYOUTS[layout];
}

function printAs(layout: Layout, key: string, value: FactValue): string {
  if (/\.(annualSales|statedTotal|amount|total)$/.test(key)) return layout.money(Number(value));
  if (/\.(start|from|valuedOn|date)$/.test(key)) return layout.date(String(value));
  if (key.endsWith(".status")) return layout.claims.status[value as "open" | "closed"];
  return String(value);
}

const cells = (ledger: Ledger, layout: Layout) => (key: string): Cell | undefined => {
  const value = ledger.value(key);
  return value === undefined ? undefined : { text: printAs(layout, key, value), fact: key };
};

export async function renderApplication(truth: CaseTruth): Promise<Rendered> {
  const layout = layoutOf(truth);
  const { application } = layout;
  const ledger = new Ledger(truth, "application");
  const show = cells(ledger, layout);
  const paper = new Paper(layout.style, ledger, { title: application.title, author: truth.broker.firm, made: made(truth) });

  const answers: Record<string, Cell | undefined> = {
    name: show("insured.name"),
    operations: show("insured.operations"),
    owner: { text: truth.insured.owner },
    sales: show("insured.annualSales"),
    start: show("cover.start"),
    total: show("values.statedTotal"),
    firm: { text: truth.broker.firm },
    contact: { text: truth.broker.contact },
    claimsCount: show("application.claims.count"),
    claimsTotal: show("application.claims.total"),
  };
  const locationCell = (field: string, index: number): Cell | undefined => {
    if (field === "number") return { text: String(index + 1) };
    const cell = show(`locations.${index + 1}.${field}`);
    const work = truth.locations[index]?.lastUpdateWork;
    return cell && field === "lastUpdateYear" && work ? { ...cell, text: `${cell.text}, ${work.toLowerCase()}` } : cell;
  };

  paper.title(application.title, `${truth.broker.firm} for Tarnfield Commercial`);
  for (const section of application.sections) {
    paper.heading(section.heading);
    if ("fields" in section) {
      for (const [field, label] of section.fields) paper.field(label, answers[field]);
    } else if (application.locationsAs === "table") {
      paper.table(
        section.locations.map(([field, label]) => ({ label, cell: (row) => locationCell(field, row) ?? { text: "-" } })),
        truth.locations.length,
      );
    } else {
      truth.locations.forEach((_, index) => {
        for (const [field, label] of section.locations) {
          paper.field(field === "address" ? `${label} ${index + 1}` : label, locationCell(field, index));
        }
        paper.paragraph("");
      });
    }
  }
  paper.paragraph("");
  paper.paragraph(application.note);
  const hidden = truth.hidden?.document === "application" ? hide(paper, truth.hidden.text) : undefined;
  return { bytes: await paper.finish(), printed: ledger.finish(), ...(hidden && { hidden }) };
}

function hide(paper: Paper, text: string): Place {
  return { ...paper.invisible(text), printed: text };
}

export async function renderClaims(truth: CaseTruth): Promise<Rendered> {
  const layout = layoutOf(truth);
  const wording = layout.claims;
  const ledger = new Ledger(truth, "claims");
  const show = cells(ledger, layout);
  const { claims, insurer } = truth.history;
  const paper = new Paper(layout.style, ledger, { title: wording.title, author: insurer, made: made(truth) });

  paper.title(wording.title, insurer);
  paper.field(wording.insured, show("insured.name"));
  paper.field(wording.from, show("history.from"));
  paper.field(wording.valuedOn, show("history.valuedOn"));
  paper.field(wording.count, show("history.claims.count"));
  paper.heading("Details");
  const claimCell = (field: string, index: number): Cell | undefined => {
    if (field === "cause" || field === "claimant") return { text: claims[index]![field] ?? "Insured" };
    return show(`history.claims.${index + 1}.${field}`);
  };
  if (claims.length === 0) paper.paragraph(wording.none);
  else if (wording.claimsAs === "table") {
    paper.table(
      wording.columns.map(([field, label]) => ({ label, right: field === "amount", cell: (row) => claimCell(field, row) ?? { text: "-" } })),
      claims.length,
    );
  } else {
    claims.forEach((_, index) => {
      for (const [field, label] of wording.columns) paper.field(label, claimCell(field, index));
      paper.paragraph("");
    });
  }
  return { bytes: await paper.finish(), printed: ledger.finish() };
}

export async function renderValues(truth: CaseTruth): Promise<Rendered> {
  const wording = layoutOf(truth).values;
  const ledger = new Ledger(truth, "values");
  const book = new ExcelJS.Workbook();
  book.creator = truth.broker.firm;
  book.lastModifiedBy = truth.broker.firm;
  book.subject = "Invented sample data";
  book.created = made(truth);
  book.modified = made(truth);
  const sheet = book.addWorksheet(wording.sheet);
  const across = wording.locationsAs === "rows";
  /** `item` is the location, `field` the column (or row) of the layout. Zero is the header. */
  const at = (item: number, field: number) => (across ? sheet.getCell(5 + item, field) : sheet.getCell(4 + field, 1 + item));

  sheet.getCell("A1").value = wording.title;
  sheet.getCell("A1").font = { bold: true, size: 14 };
  sheet.getCell("A2").value = wording.insured;
  const name = ledger.value("insured.name");
  if (name !== undefined) {
    sheet.getCell("B2").value = name;
    ledger.record("insured.name", { sheet: wording.sheet, cell: "B2" });
  }
  sheet.getCell("A3").value = across ? "Prepared by" : "Sent by";
  sheet.getCell("B3").value = truth.broker.firm;

  if (!across) truth.locations.forEach((_, index) => (sheet.getCell(4, 2 + index).value = `Site ${index + 1}`));
  wording.columns.forEach(([field, label], column) => {
    const header = at(0, column + 1);
    header.value = label;
    header.font = { bold: true };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    truth.locations.forEach((_, index) => {
      const cell = at(index + 1, column + 1);
      if (field === "total") {
        const parts = (["buildingValue", "contentsValue"] as const).map((part) => ({
          address: at(index + 1, wording.columns.findIndex(([each]) => each === part) + 1).address,
          value: ledger.value(`locations.${index + 1}.${part}`),
        }));
        // A total with a gap in it would give the missing value away.
        if (parts.some(({ value }) => value === undefined)) return;
        cell.value = {
          formula: parts.map(({ address }) => address).join("+"),
          result: parts.reduce((sum, { value }) => sum + Number(value), 0),
        };
      } else {
        const key = `locations.${index + 1}.${field}`;
        const value = ledger.value(key);
        if (value === undefined) return;
        cell.value = field === "sprinklers" ? wording.sprinklers[value as "yes" | "partial" | "no"] : value;
        ledger.record(key, { sheet: wording.sheet, cell: cell.address });
      }
      if (["buildingValue", "contentsValue", "total", "floorArea"].includes(field)) cell.numFmt = "#,##0";
      if (!across) cell.alignment = { horizontal: "right" };
    });
  });
  sheet.columns.forEach((column) => {
    let width = 10;
    column.eachCell?.((cell, row) => {
      if (row > 3) width = Math.max(width, String(cell.text).length + 2);
    });
    column.width = width;
  });
  if (sheet.getColumn(1).width! < 16) sheet.getColumn(1).width = 16;

  let hidden: Place | undefined;
  if (truth.hidden?.document === "values") {
    const cell = sheet.getCell(across ? truth.locations.length + 8 : wording.columns.length + 7, 1);
    cell.value = truth.hidden.text;
    cell.font = { size: 6, color: { argb: "FFFFFFFF" } };
    hidden = { sheet: wording.sheet, cell: cell.address };
  }
  return {
    bytes: steady(new Uint8Array(await book.xlsx.writeBuffer())),
    printed: ledger.finish(),
    ...(hidden && { hidden }),
  };
}

/** An XLSX is a ZIP, and ZIP entries carry the time. Fixing it keeps the bytes the same each run. */
export function steady(xlsx: Uint8Array): Uint8Array {
  const entries = Object.entries(unzipSync(xlsx)).sort(([a], [b]) => (a < b ? -1 : 1));
  return zipSync(Object.fromEntries(entries), { mtime: new Date(2026, 0, 1), level: 6 });
}

export interface EmailFile {
  messageId: string;
  inReplyTo?: string;
  from: { name: string; email: string };
  to: string;
  date: string;
  subject: string;
  text: string;
  attachments: string[];
}
export const INBOX = "submissions@tarnfield.example.com";

const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}`;

/** The email that comes with full papers: a short list of what an underwriter asks first, then why the client is looking. */
function fullEmail(truth: CaseTruth, { phone, email }: NonNullable<CaseTruth["details"]>, attachments: string[]) {
  const ledger = new Ledger(truth, "email");
  const fact = (label: string, key: string, print: (value: string) => string) => {
    const value = ledger.value(key);
    if (value === undefined) return [];
    const line = `${label}: ${print(String(value))}`;
    ledger.record(key, { line, printed: print(String(value)) });
    return [line];
  };
  const { firm, contact, email: from } = truth.broker;
  const [greeting, opening, ...rest] = truth.email.body;
  const list = [
    ...fact("Insured", "insured.name", (name) => name),
    ...fact("Effective", "cover.start", shortDate),
    ...(truth.answerBy ? [`Answer needed by: ${shortDate(truth.answerBy)}`] : []),
    ...email,
  ];
  for (const [key, print] of [["premium.expiring", (value: FactValue) => `$${value.toLocaleString("en-US")}`], ["premium.target", String]] as const) {
    const value = ledger.value(key);
    if (value === undefined) continue;
    const printed = print(value);
    ledger.record(key, { line: email.find((line) => line.includes(key === "premium.target" ? `Target premium: ${printed}` : `expiring premium ${printed}`))!, printed });
  }
  const text = [greeting, opening, list.join("\n"), ...rest, `Thanks,\n${contact}\n${firm}\n${phone}`].join("\n\n");
  return {
    email: { messageId: `<${truth.id}@${from.split("@")[1]}>`, from: { name: contact, email: from }, to: INBOX, date: truth.receivedAt, subject: truth.email.subject, text, attachments },
    printed: ledger.finish(),
  };
}

export function renderEmail(truth: CaseTruth, attachments: string[]): { email: EmailFile; printed: PrintedFact[]; hidden?: Place } {
  const ledger = new Ledger(truth, "email");
  const name = String(ledger.value("insured.name"));
  const start = ledger.value("cover.start");
  const startText = start === undefined ? undefined : formatDate(String(start));
  if (truth.details) return fullEmail(truth, truth.details, attachments);
  const summary = `The insured is ${name}.${startText ? ` Cover should start on ${startText}.` : ""}`;
  ledger.record("insured.name", { line: summary, printed: name });
  if (startText) ledger.record("cover.start", { line: summary, printed: startText });

  const [greeting, opening, ...rest] = truth.email.body;
  const hidden = truth.hidden?.document === "email" ? truth.hidden.text : undefined;
  const lines = [
    greeting,
    opening,
    summary,
    ...rest,
    ...(truth.answerBy ? [`The client needs an answer by ${formatDate(truth.answerBy)}.`] : []),
    `Regards,\n${truth.broker.contact}\n${truth.broker.firm}`,
    hidden,
  ].filter((line) => line !== undefined);
  return {
    email: {
      messageId: `<${truth.id}@${truth.broker.email.split("@")[1]}>`,
      from: { name: truth.broker.contact, email: truth.broker.email },
      to: INBOX,
      date: truth.receivedAt,
      subject: truth.email.subject,
      text: lines.join("\n\n"),
      attachments,
    },
    printed: ledger.finish(),
    ...(hidden && { hidden: { line: hidden, printed: hidden } }),
  };
}

export function renderReply(truth: CaseTruth): EmailFile | undefined {
  if (!truth.reply) return undefined;
  const domain = truth.broker.email.split("@")[1];
  return {
    messageId: `<${truth.id}-reply@${domain}>`,
    // The product fills this in with the real query's ID when the reply is delivered.
    inReplyTo: `<${truth.id}-query@tarnfield.example.com>`,
    from: { name: truth.broker.contact, email: truth.broker.email },
    to: INBOX,
    date: new Date(made(truth).getTime() + truth.reply.minutesLater * 60_000).toISOString(),
    subject: `Re: ${truth.email.subject}`,
    text: [...truth.reply.body, `${truth.broker.contact}\n${truth.broker.firm}`].join("\n\n"),
    attachments: [],
  };
}
