import PDFDocument from "pdfkit";
import type { Ledger, Place } from "./places";

const MARGIN = 48;
const PAGE = { width: 612, height: 792 };
const WIDTH = PAGE.width - MARGIN * 2;

export interface Style {
  font: string;
  bold: string;
  accent: string;
  banner: "band" | "rule" | "plain";
  labelWidth: number;
}
/** A piece of text, and the fact it shows if it shows one. */
export interface Cell {
  text: string;
  fact?: string;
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

  constructor(
    private readonly style: Style,
    private readonly ledger: Ledger,
    info: { title: string; author: string; made: Date },
  ) {
    this.doc = new PDFDocument({
      size: "LETTER",
      margin: 0,
      // Uncompressed, so the same case gives the same bytes on every computer.
      compress: false,
      info: { Title: info.title, Author: info.author, Subject: "Invented sample data", CreationDate: info.made, ModDate: info.made },
    });
    this.doc.on("data", (chunk: Buffer) => this.chunks.push(chunk));
  }

  title(text: string, under: string) {
    const { bold, font, accent, banner } = this.style;
    if (banner === "band") this.doc.rect(0, 0, PAGE.width, 84).fill(accent);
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
    const gap = (WIDTH - widths.reduce((sum, width) => sum + width, 0)) / Math.max(1, columns.length - 1);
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
    this.doc.end();
    await ended;
    return Buffer.concat(this.chunks);
  }

  private note(cell: Cell, { page, line }: { page: number; line: string }) {
    const place: Place = { page, line, printed: cell.text };
    if (cell.fact) this.ledger.record(cell.fact, place);
  }

  private room(needed: number) {
    if (this.y + needed <= PAGE.height - MARGIN) return;
    this.doc.addPage();
    this.page += 1;
    this.y = MARGIN;
  }

  private rule(colour: string, weight: number) {
    this.doc.moveTo(MARGIN, this.y).lineTo(MARGIN + WIDTH, this.y).lineWidth(weight).stroke(colour);
  }

  private measure(text: string, font: string, size: number) {
    return this.doc.font(font).fontSize(size).widthOfString(text);
  }

  private write(parts: { text: string; x: number; bold?: boolean }[], { font, size, colour }: { font: string; size: number; colour: string }) {
    for (const { text, x, bold } of parts) {
      const face = bold ? this.style.bold : font;
      if (x + this.measure(text, face, size) > PAGE.width - MARGIN + 1) throw new Error(`"${text}" is too wide for the page.`);
      this.doc.font(face).fontSize(size).fillColor(colour).text(text, x, this.y, { lineBreak: false });
    }
    return { page: this.page, line: parts.map(({ text }) => text).join(" ") };
  }
}
