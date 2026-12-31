import PDFDocument from "pdfkit";
import type { Ledger, Place } from "./places";

const MARGIN = 48;
const PORTRAIT = { width: 612, height: 792 };
const LANDSCAPE = { width: 792, height: 612 };

export interface Style {
  font: string;
  bold: string;
  accent: string;
  banner: "band" | "rule" | "plain";
  labelWidth: number;
  /** The colour of a form's section bars. */
  shade?: string;
}
/** A piece of text, and the fact it shows if it shows one. */
export interface Cell {
  text: string;
  fact?: string;
  /** Other facts in the same piece of text, such as both dates in "02/05/2026 - 02/05/2027". */
  also?: { fact: string; printed: string }[];
}
export interface Column {
  label: string;
  cell: (row: number) => Cell;
  right?: boolean;
}

/** Draws one line of text at a time, so every printed line can be named in the answer key. */
export class Paper {
  private readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private y = MARGIN;
  private page = 1;
  private readonly size: { width: number; height: number };
  private readonly width: number;
  private readonly footer: string | undefined;

  constructor(
    private readonly style: Style,
    private readonly ledger: Ledger,
    info: { title: string; author: string; made: Date },
    { landscape = false, footer }: { landscape?: boolean; footer?: string } = {},
  ) {
    this.size = landscape ? LANDSCAPE : PORTRAIT;
    this.width = this.size.width - MARGIN * 2;
    this.footer = footer;
    this.doc = new PDFDocument({
      size: "LETTER",
      layout: landscape ? "landscape" : "portrait",
      margin: 0,
      // Uncompressed, so the same case gives the same bytes on every computer.
      compress: false,
      info: { Title: info.title, Author: info.author, Subject: "Invented sample data", CreationDate: info.made, ModDate: info.made },
    });
    this.doc.on("data", (chunk: Buffer) => this.chunks.push(chunk));
  }

  /** The top of a form: its name, with a note at the right. */
  form(text: string, right: string) {
    const { bold, accent } = this.style;
    this.write([{ text, x: MARGIN }], { font: bold, size: 14, colour: accent });
    this.y += 4;
    this.write([{ text: right, x: this.size.width - MARGIN - this.measure(right, this.style.font, 8) }], { font: this.style.font, size: 8, colour: "#1f2937" });
    this.y += 18;
  }

  /** A shaded bar, as forms use between sections. */
  bar(text: string, keep = 60) {
    this.room(keep);
    this.y += 4;
    this.doc.rect(MARGIN, this.y, this.width, 14).fill(this.style.shade ?? "#e2e8f0");
    this.y += 3.5;
    this.write([{ text, x: MARGIN + 4 }], { font: this.style.bold, size: 8.5, colour: "#111827" });
    this.y += 14.5;
  }

  /** Several labels and values side by side, in columns of equal width. */
  row(fields: [label: string, value: Cell | undefined][], columns = fields.length, labelWidth = 92) {
    this.room(14);
    const place = this.write(
      fields.flatMap(([label, value], index) => {
        const x = MARGIN + (index * this.width) / columns;
        return [{ text: label, x }, ...(value ? [{ text: value.text, x: x + labelWidth, bold: true }] : [])];
      }),
      { font: this.style.font, size: 8, colour: "#1f2937" },
    );
    for (const [, value] of fields) if (value) this.note(value, place);
    this.y += 13;
  }

  /** Text that can run over several lines. With a fact, the whole text after the label is its value. */
  text(text: string, { fact, label = "" }: { fact?: string; label?: string } = {}) {
    const size = 8;
    let line = "";
    const printed: { page: number; line: string }[] = [];
    const flush = () => {
      this.room(12);
      printed.push(this.write([{ text: line, x: MARGIN }], { font: this.style.font, size, colour: "#1f2937" }));
      this.y += 11;
    };
    for (const word of `${label}${text}`.split(" ")) {
      const longer = line ? `${line} ${word}` : word;
      if (this.measure(longer, this.style.font, size) <= this.width) line = longer;
      else {
        flush();
        line = word;
      }
    }
    flush();
    if (!fact) return;
    const { page } = printed[0]!;
    if (printed.some((each) => each.page !== page)) throw new Error(`${fact} runs over two pages, so nobody could cite it.`);
    this.ledger.record(fact, { page, lines: printed.map((each) => each.line), printed: text });
  }

  space(height: number) {
    this.y += height;
  }

  title(text: string, under: string) {
    const { bold, font, accent, banner } = this.style;
    if (banner === "band") this.doc.rect(0, 0, this.size.width, 84).fill(accent);
    this.y = banner === "band" ? 26 : MARGIN;
    this.write([{ text, x: MARGIN }], { font: bold, size: 18, colour: banner === "band" ? "#ffffff" : accent });
    this.y += 24;
    this.write([{ text: under, x: MARGIN }], { font, size: 9.5, colour: banner === "band" ? "#e2e8f0" : "#475569" });
    this.y += banner === "band" ? 50 : 18;
    if (banner === "rule") this.rule(accent, 1.5);
    this.y += 8;
  }

  heading(text: string) {
    this.room(48);
    this.y += 12;
    this.write([{ text, x: MARGIN }], { font: this.style.bold, size: 11.5, colour: this.style.accent });
    this.y += 16;
    this.rule("#cbd5e1", 0.5);
    this.y += 7;
  }

  /** One label and its value. A value nobody gave is left blank, as on a real form. */
  field(label: string, value: Cell | undefined) {
    this.room(18);
    const place = this.write(
      [{ text: label, x: MARGIN }, ...(value ? [{ text: value.text, x: MARGIN + this.style.labelWidth, bold: true }] : [])],
      { font: this.style.font, size: 10, colour: "#1f2937" },
    );
    if (value) this.note(value, place);
    this.y += 17;
  }

  table(columns: Column[], rows: number) {
    const size = 8;
    const cells = columns.map(({ cell }) => Array.from({ length: rows }, (_, row) => cell(row)));
    const widths = columns.map(({ label }, index) =>
      Math.max(this.measure(label, this.style.bold, size), ...cells[index]!.map(({ text }) => this.measure(text, this.style.font, size))),
    );
    const gap = (this.width - widths.reduce((sum, width) => sum + width, 0)) / Math.max(1, columns.length - 1);
    if (gap < 6) throw new Error(`The table "${columns.map(({ label }) => label)}" is too wide for the page.`);
    const starts = widths.map((_, index) => MARGIN + widths.slice(0, index).reduce((sum, width) => sum + width + gap, 0));
    const line = (texts: string[], font: string) =>
      this.write(
        texts.map((text, index) => ({
          text,
          x: starts[index]! + (columns[index]!.right ? widths[index]! - this.measure(text, font, size) : 0),
        })),
        { font, size, colour: "#1f2937" },
      );

    this.room(40);
    line(columns.map(({ label }) => label), this.style.bold);
    this.y += 13;
    this.rule("#94a3b8", 0.5);
    this.y += 5;
    for (let row = 0; row < rows; row += 1) {
      this.room(16);
      const place = line(cells.map((column) => column[row]!.text), this.style.font);
      for (const column of cells) this.note(column[row]!, place);
      this.y += 15;
    }
    this.y += 4;
  }

  paragraph(text: string) {
    this.room(18);
    this.write([{ text, x: MARGIN }], { font: this.style.font, size: 9, colour: "#475569" });
    this.y += 15;
  }

  /** White on white: a person reading the page wouldn't see it, but a computer would. */
  invisible(text: string) {
    this.room(12);
    const place = this.write([{ text, x: MARGIN }], { font: this.style.font, size: 5, colour: "#ffffff" });
    this.y += 10;
    return place;
  }

  async finish(): Promise<Uint8Array> {
    const ended = new Promise<void>((resolve) => this.doc.on("end", () => resolve()));
    this.foot();
    this.doc.end();
    await ended;
    return Buffer.concat(this.chunks);
  }

  private note(cell: Cell, { page, line }: { page: number; line: string }) {
    const at = (printed: string): Place => ({ page, line, printed });
    if (cell.fact) this.ledger.record(cell.fact, at(cell.text));
    for (const { fact, printed } of cell.also ?? []) this.ledger.record(fact, at(printed));
  }

  private room(needed: number) {
    if (this.y + needed <= this.size.height - MARGIN) return;
    this.foot();
    this.doc.addPage();
    this.page += 1;
    this.y = MARGIN;
  }

  private foot() {
    if (!this.footer) return;
    const text = `${this.footer}  Page ${this.page}`;
    this.doc.font(this.style.font).fontSize(7).fillColor("#64748b").text(text, MARGIN, this.size.height - 32, { lineBreak: false });
  }

  private rule(colour: string, weight: number) {
    this.doc.moveTo(MARGIN, this.y).lineTo(MARGIN + this.width, this.y).lineWidth(weight).stroke(colour);
  }

  private measure(text: string, font: string, size: number) {
    return this.doc.font(font).fontSize(size).widthOfString(text);
  }

  private write(parts: { text: string; x: number; bold?: boolean }[], { font, size, colour }: { font: string; size: number; colour: string }) {
    for (const { text, x, bold } of parts) {
      const face = bold ? this.style.bold : font;
      if (x + this.measure(text, face, size) > this.size.width - MARGIN + 1) throw new Error(`"${text}" is too wide for the page.`);
      this.doc.font(face).fontSize(size).fillColor(colour).text(text, x, this.y, { lineBreak: false });
    }
    return { page: this.page, line: parts.map(({ text }) => text).join(" ") };
  }
}
