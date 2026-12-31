import ExcelJS from "exceljs";
import { type CaseTruth, policyTerms, QUESTIONS, REPORTED_QUESTIONS } from "../../../src/domain/case-truth";
import type { FactValue } from "../../../src/domain/facts";
import { made, type Rendered, steady } from "./documents";
import { type Pack, type PackLayoutId, PACKS } from "./packs";
import { type Cell, Paper } from "./pdf";
import { Ledger } from "./places";

/** The six construction classes insurers use, by the plain names our cases use. */
const ISO_CLASS: Record<string, number> = {
  Frame: 1, "Joisted masonry": 2, "Non-combustible steel": 3, "Masonry non-combustible": 4, "Modified fire resistive": 5, "Fire resistive": 6,
};

const date = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const number = (value: number) => value.toLocaleString("en-US");
const money = (value: number) => `$${number(value)}`;
const plain = (text: string | number): Cell => ({ text: String(text) });

function packOf(truth: CaseTruth): { pack: Pack; details: NonNullable<CaseTruth["details"]> } {
  if (!truth.details) throw new Error(`${truth.id} has no details for full broker papers.`);
  return { pack: PACKS[truth.layout as PackLayoutId], details: truth.details };
}

const showFrom = (ledger: Ledger, print: (value: FactValue) => string = String) => (key: string): Cell | undefined => {
  const value = ledger.value(key);
  return value === undefined ? undefined : { text: print(value), fact: key };
};

const policyNumber = (prefix: string, start: string) => `${prefix}-${start.slice(2, 4)}`;

export async function packApplication(truth: CaseTruth): Promise<Rendered> {
  const { pack, details } = packOf(truth);
  const { broker, insured, history, locations } = truth;
  const title = "Commercial property application";
  const ledger = new Ledger(truth, "application");
  const paper = new Paper(pack.style, ledger, { title, author: broker.firm, made: made(truth) }, { footer: `${broker.firm}  |  ${title}  |` });
  const [show, amount, day] = [showFrom(ledger), showFrom(ledger, (value) => money(Number(value))), showFrom(ledger, (value) => date(String(value)))];

  paper.form(title, `Date ${date(truth.receivedAt.slice(0, 10))}`);
  paper.bar("Producer");
  paper.row([["Agency", plain(broker.firm)], ["Producer", plain(broker.contact)]]);
  paper.row([["Phone", plain(details.phone)], ["Email", plain(broker.email)]]);
  paper.row([["Requested from", plain("Tarnfield Commercial")], ["Transaction", plain("New business, quote")]]);

  paper.bar("Applicant");
  paper.row([["Named insured", show("insured.name")]], 1);
  paper.row([["Entity type", plain(details.entity)], ["In business since", show("insured.startedYear")]]);
  paper.row([["Owner", plain(insured.owner)], ["Employees", show("insured.employees")]]);
  paper.row([["Annual sales", amount("insured.annualSales")], ["Industry code", plain(details.industry)]]);
  paper.row([["Nature of business", show("insured.operations")]], 1);

  paper.bar("Description of operations");
  const description = ledger.value("insured.description");
  if (description !== undefined) paper.text(String(description), { fact: "insured.description" });

  paper.bar("Coverage requested");
  paper.row([["Effective date", day("cover.start")], ["Total insured value", amount("values.statedTotal")]]);
  paper.row([["Valuation", show("terms.valuation")], ["Causes of loss", show("terms.causesOfLoss")]]);
  paper.row([["Coinsurance", show("terms.coinsurance")], ["Deductible", amount("terms.deductible")]]);
  paper.row([["Wind and hail", show("terms.windAndHail")], ["Business income", show("terms.businessIncome")]]);

  paper.bar("General information");
  Object.entries(QUESTIONS).forEach(([key, question], index) => {
    const answer = details.yes[key as keyof typeof QUESTIONS];
    const reported = REPORTED_QUESTIONS.some((each) => each === key);
    paper.row([[`${index + 1}. ${question}`, reported ? showFrom(ledger, (value) => (value === "yes" ? "Yes" : "No"))(`risk.${key}`) : plain(answer ? "Yes" : "No")]], 1, 330);
    if (answer) paper.text(answer, { label: "Explanation: ", ...(reported ? { fact: `risk.${key}Detail` } : {}) });
  });

  paper.bar("Prior insurance", 90);
  const terms = policyTerms(truth).slice(0, details.premiums.length);
  const policy = (row: number, field: string) => `policies.${row + 1}.${field}`;
  paper.table(
    [
      {
        label: "Policy term",
        cell: (row) => {
          const [start, end] = [date(terms[row]!.start), date(terms[row]!.end)];
          return { text: `${start} - ${end}`, also: [{ fact: policy(row, "start"), printed: start }, { fact: policy(row, "end"), printed: end }] };
        },
      },
      { label: "Insurer", cell: (row) => show(policy(row, "insurer")) ?? plain("-") },
      { label: "Policy number", cell: (row) => plain(policyNumber(details.policy, terms[row]!.start)) },
      { label: "Premium", right: true, cell: (row) => amount(policy(row, "premium")) ?? plain("-") },
    ],
    terms.length,
  );

  paper.bar("Loss history, last 5 years", 70);
  paper.row([["Number of claims", show("application.claims.count")], ["Total of claims", amount("application.claims.total")]]);
  if (ledger.value("application.claims.count") === 0) paper.text("No losses to report.");
  else if (history.claims.length) {
    paper.table(
      [
        { label: "Date of loss", cell: (row) => plain(date(history.claims[row]!.date)) },
        { label: "Location", cell: (row) => plain(details.claims[row]!.location) },
        { label: "What happened", cell: (row) => plain(history.claims[row]!.cause) },
        { label: "Status", cell: (row) => plain(history.claims[row]!.status === "open" ? "Open" : "Closed") },
        { label: "Paid and reserved", right: true, cell: (row) => plain(money(history.claims[row]!.amount)) },
      ],
      history.claims.length,
    );
  }

  locations.forEach((_, index) => {
    const key = (field: string) => `locations.${index + 1}.${field}`;
    const roofYear = show(key("roofYear"));
    const updated = ledger.value(key("lastUpdateYear"));
    paper.bar(`Location ${index + 1}, building 1`, 150);
    paper.row([["Address", show(key("address"))]], 1);
    paper.row([["Occupied as", show(key("use"))], ["Interest", plain("Owner, 100% occupied")]]);
    paper.row([["Construction", show(key("construction"))], ["Protection class", show(key("protectionClass"))]]);
    paper.row([["Stories", show(key("stories"))], ["Year built", show(key("yearBuilt"))]]);
    paper.row([["Area (sq ft)", showFrom(ledger, (value) => number(Number(value)))(key("floorArea"))], ["Sprinklered", showFrom(ledger, (value) => ({ yes: "Yes", partial: "Partial", no: "No" })[String(value)]!)(key("sprinklers"))]]);
    paper.row([["Building limit", amount(key("buildingValue"))], ["Contents limit", amount(key("contentsValue"))]]);
    paper.row([["Roof", show(key("roof"))], ["Roof replaced", roofYear && { ...roofYear, ...(updated === undefined ? {} : { also: [{ fact: key("lastUpdateYear"), printed: String(updated) }] }) }]]);
    paper.row([["Wiring", show(key("wiring"))], ["Plumbing", show(key("plumbing"))], ["Heating", show(key("heating"))]], 3);
    paper.row([["Hydrant", show(key("hydrant"))], ["Fire station", show(key("fireStation"))], ["Alarms", show(key("alarms"))]], 3);
    paper.row([["Exposures", show(key("exposures"))]], 1);
  });

  paper.space(8);
  paper.text("The applicant confirms that these answers are complete and true to the best of their knowledge.");
  paper.row([["Applicant", plain("Signed, copy on file")], ["Producer", plain(broker.contact)]]);
  return { bytes: await paper.finish(), printed: ledger.finish() };
}

export async function packClaims(truth: CaseTruth): Promise<Rendered> {
  const { pack, details } = packOf(truth);
  const { claims, insurer } = truth.history;
  const { title, valuedOn, from, none, columns } = pack.claims;
  const ledger = new Ledger(truth, "claims");
  const paper = new Paper(pack.style, ledger, { title, author: insurer, made: made(truth) }, { landscape: true, footer: `${insurer}  |  ${title}  |  Amounts can change while a claim is open.  |` });
  const [show, amount, day] = [showFrom(ledger), showFrom(ledger, (value) => number(Number(value))), showFrom(ledger, (value) => date(String(value)))];

  paper.form(insurer, `${title}, commercial property`);
  paper.row([["Named insured", show("insured.name")], [valuedOn, day("history.valuedOn")]]);
  paper.row([["Producer", plain(truth.broker.firm)], [from, day("history.from")]]);

  for (const { start, end } of policyTerms(truth).toReversed()) {
    paper.bar(`Policy ${policyNumber(details.policy, start)}    Term ${date(start)} - ${date(end)}    Property`, 70);
    const inTerm = claims.flatMap((claim, index) => (claim.date >= start && claim.date < end ? [index] : []));
    if (!inTerm.length) paper.text(none);
    else {
      const more = (row: number) => details.claims[inTerm[row]!]!;
      const claim = (row: number) => claims[inTerm[row]!]!;
      const key = (row: number, field: string) => `history.claims.${inTerm[row]! + 1}.${field}`;
      const rest = (row: number) => claim(row).amount - more(row).expense;
      const isOpen = (row: number) => claim(row).status === "open";
      paper.table(
        [
          { label: columns.number, cell: (row) => plain(more(row).number) },
          { label: columns.date, cell: (row) => day(key(row, "date")) ?? plain("-") },
          { label: columns.reported, cell: (row) => plain(date(more(row).reported)) },
          { label: columns.status, cell: (row) => showFrom(ledger, (value) => (value === "open" ? "Open" : "Closed"))(key(row, "status")) ?? plain("-") },
          { label: columns.location, cell: (row) => show(key(row, "location")) ?? plain("-") },
          { label: columns.cause, cell: (row) => plain(claim(row).cause) },
          { label: columns.paid, right: true, cell: (row) => plain(isOpen(row) ? 0 : number(rest(row))) },
          { label: columns.expense, right: true, cell: (row) => plain(number(more(row).expense)) },
          { label: columns.reserve, right: true, cell: (row) => plain(isOpen(row) ? number(rest(row)) : 0) },
          { label: columns.amount, right: true, cell: (row) => amount(key(row, "amount")) ?? plain("-") },
        ],
        inTerm.length,
      );
      inTerm.forEach((_, row) => {
        const description = ledger.value(key(row, "description"));
        if (description !== undefined) paper.text(String(description), { fact: key(row, "description"), label: `${more(row).number}: ` });
        if (claim(row).claimant) paper.text(`Claimant: ${claim(row).claimant}`);
      });
    }
  }
  paper.bar("All policy terms");
  paper.row([["Claims in period", show("history.claims.count")], ["Open claims", plain(claims.filter(({ status }) => status === "open").length)]]);
  return { bytes: await paper.finish(), printed: ledger.finish() };
}

const MONEY_COLUMNS = ["buildingValue", "contentsValue", "total", "perFoot"];

export async function packValues(truth: CaseTruth): Promise<Rendered> {
  const { pack, details } = packOf(truth);
  const wording = pack.values;
  const ledger = new Ledger(truth, "values");
  const book = new ExcelJS.Workbook();
  book.creator = truth.broker.firm;
  book.lastModifiedBy = truth.broker.firm;
  book.subject = "Invented sample data";
  book.created = made(truth);
  book.modified = made(truth);
  const sheet = book.addWorksheet(wording.sheet);

  sheet.getCell("A1").value = wording.title;
  sheet.getCell("A1").font = { bold: true, size: 14 };
  sheet.getCell("A2").value = "Named insured";
  const name = ledger.value("insured.name");
  if (name !== undefined) {
    sheet.getCell("D2").value = name;
    ledger.record("insured.name", { sheet: wording.sheet, cell: "D2" });
  }
  [`Prepared by ${truth.broker.firm}`, ...wording.remarks].forEach((remark, index) => (sheet.getCell(3 + index, 1).value = remark));
  const headings = 5 + wording.remarks.length;
  const [first, last] = [headings + 1, headings + truth.locations.length];
  const letter = (field: string) => sheet.getColumn(wording.columns.findIndex(([each]) => each === field) + 1).letter;
  const total = (index: number) => {
    const parts = ["buildingValue", "contentsValue"].map((part) => ledger.value(`locations.${index + 1}.${part}`));
    // A total with a gap in it would give the missing value away.
    return parts.includes(undefined) ? undefined : parts.reduce<number>((sum, part) => sum + Number(part), 0);
  };

  wording.columns.forEach(([field, label], column) => {
    const heading = sheet.getCell(headings, column + 1);
    heading.value = label;
    heading.font = { bold: true, color: { argb: "FFFFFFFF" } };
    heading.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${pack.style.accent.slice(1).toUpperCase()}` } };
    truth.locations.forEach((location, index) => {
      const row = first + index;
      const cell = sheet.getCell(row, column + 1);
      const more = details.locations[index]!;
      const key = `locations.${index + 1}.${field}`;
      const graded = ledger.value(key);
      const [building, contents, area] = [`${letter("buildingValue")}${row}`, `${letter("contentsValue")}${row}`, `${letter("floorArea")}${row}`];
      if (graded !== undefined) {
        cell.value = field === "sprinklers" ? wording.sprinklers[graded as "yes" | "partial" | "no"] : graded;
        ledger.record(key, { sheet: wording.sheet, cell: cell.address });
        // The roof column says both when the roof was replaced and when the building was last updated.
        const roofYear = `locations.${index + 1}.roofYear`;
        if (field === "lastUpdateYear" && ledger.value(roofYear) !== undefined) ledger.record(roofYear, { sheet: wording.sheet, cell: cell.address });
      } else if (field === "number") cell.value = index + 1;
      else if (field === "building") cell.value = 1;
      else if (field === "iso") cell.value = ISO_CLASS[location.construction]!;
      else if (field === "total" && total(index) !== undefined) cell.value = { formula: `${building}+${contents}`, result: total(index)! };
      else if (field === "perFoot") cell.value = { formula: `ROUND(${building}/${area},0)`, result: Math.round(location.buildingValue / location.floorArea) };
      else if (field === "name" || field === "county" || field === "comment") cell.value = more[field] ?? null;
      if (MONEY_COLUMNS.includes(field)) cell.numFmt = '"$"#,##0';
      if (field === "floorArea") cell.numFmt = "#,##0";
    });
  });

  const totals = last + 1;
  sheet.getCell(totals, 1).value = "Total";
  for (const field of ["floorArea", "buildingValue", "contentsValue", "total"]) {
    const values = truth.locations.map((_, index) => (field === "total" ? total(index) : ledger.value(`locations.${index + 1}.${field}`)));
    if (values.includes(undefined)) continue;
    const cell = sheet.getCell(`${letter(field)}${totals}`);
    cell.value = { formula: `SUM(${letter(field)}${first}:${letter(field)}${last})`, result: values.reduce<number>((sum, value) => sum + Number(value), 0) };
    cell.numFmt = field === "floorArea" ? "#,##0" : '"$"#,##0';
  }
  sheet.getRow(totals).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: headings }];
  sheet.columns.forEach((column) => {
    let width = 7;
    column.eachCell?.((cell, row) => {
      if (row >= headings) width = Math.max(width, String(cell.result ?? cell.text).length + 3);
    });
    column.width = width;
  });

  const notes = book.addWorksheet("Notes");
  notes.getCell("A1").value = "ISO class: 1 frame, 2 joisted masonry, 3 non-combustible, 4 masonry non-combustible, 5 modified fire resistive, 6 fire resistive.";
  notes.getCell("A2").value = "The protection class is the fire service grade for the address, from 1 (best) to 10.";
  notes.getColumn(1).width = 120;
  return { bytes: steady(new Uint8Array(await book.xlsx.writeBuffer())), printed: ledger.finish() };
}
