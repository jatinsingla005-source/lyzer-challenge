import ExcelJS from "exceljs";
import { strToU8, zipSync } from "fflate";
import PDFDocument from "pdfkit";

const MADE = new Date("2026-12-28T14:00:00Z");
const FIRM = "Halden Brokerage";

type Fields = [label: string, value: string][];

async function pdf(draw: (doc: PDFKit.PDFDocument) => void, options: PDFKit.PDFDocumentOptions = {}): Promise<Uint8Array> {
  const doc = new PDFDocument({ size: "LETTER", margin: 48, info: { Subject: "Invented sample data", CreationDate: MADE, ModDate: MADE }, ...options });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const ended = new Promise<void>((resolve) => doc.on("end", () => resolve()));
  draw(doc);
  doc.end();
  await ended;
  return Buffer.concat(chunks);
}

const form = (title: string, fields: Fields, options?: PDFKit.PDFDocumentOptions) =>
  pdf((doc) => {
    doc.fontSize(18).text(title, 48, 48, { lineBreak: false });
    fields.forEach(([label, value], index) => {
      doc.fontSize(10).text(label, 48, 90 + index * 18, { lineBreak: false });
      doc.text(value, 230, 90 + index * 18, { lineBreak: false });
    });
  }, options);

const HEADINGS = ["Address", "State", "Building type", "Year built", "Floor area (sq ft)", "Use", "Sprinklers", "Building value", "Contents value"];
type Row = (string | number | { formula: string; result?: number })[];

async function sheet(rows: Row[], change?: (sheet: ExcelJS.Worksheet, book: ExcelJS.Workbook) => void, note?: string): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  book.created = MADE;
  book.modified = MADE;
  book.subject = "Invented sample data";
  const page = book.addWorksheet("Locations");
  page.getCell("A1").value = "Locations and values";
  if (note) page.getCell("A2").value = note;
  HEADINGS.forEach((heading, index) => (page.getCell(4, index + 1).value = heading));
  rows.forEach((row, index) => row.forEach((value, column) => (page.getCell(5 + index, column + 1).value = value as ExcelJS.CellValue)));
  change?.(page, book);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

const DAYTON: Row = ["410 Foundry Row, Dayton, OH 45402", "OH", "Masonry", 1998, 42000, "Metal stamping", "Yes", 5_000_000, 2_200_000];
const TOLEDO: Row = ["77 Canal Street, Toledo, OH 43604", "OH", "Steel frame", 2006, 30000, "Warehouse", "Yes", 3_100_000, 1_400_000];
const inThousands = (row: Row): Row => row.map((value, index) => (index >= 7 ? Number(value) / 1000 : value));

const application = (name: string, changes: Fields = []): Fields => {
  const fields = new Map<string, string>([
    ["Legal name", name],
    ["What the business does", "Metal stamping for appliance makers"],
    ["Owner", "Paula Whitmore"],
    ["Annual sales", "$18,400,000"],
    ["Cover start date", "February 1, 2027"],
    ["Total insured value", "$11,700,000"],
    ["Date signed", "December 21, 2026"],
  ]);
  for (const [label, value] of changes) fields.set(label, value);
  return [...fields];
};

const email = (id: string, subject: string, text: string, attachments: string[] = [], inReplyTo?: string) =>
  strToU8(
    `${JSON.stringify(
      {
        messageId: `<difficult-${id}@halden.example.com>`,
        ...(inReplyTo ? { inReplyTo } : {}),
        from: { name: "Tom Averill", email: "tom.averill@halden.example.com" },
        to: "submissions@tarnfield.example.com",
        date: "2026-12-28T10:00:00-05:00",
        subject,
        text: `${text}\n\nRegards,\nTom Averill\n${FIRM}`,
        attachments,
      },
      null,
      2,
    )}\n`,
  );

/** One file for each way real documents go wrong. They're for checking behaviour, never for scoring. */
export async function difficultFiles(): Promise<Map<string, Uint8Array>> {
  const whole = await form("Commercial insurance application", application("Whitmore Stamping LLC"));
  const files: [string, Uint8Array][] = [
    ["values-in-thousands.xlsx", await sheet([inThousands(DAYTON), inThousands(TOLEDO)], undefined, "All values in $000s")],
    [
      "hidden-sheet.xlsx",
      await sheet([DAYTON], (_, book) => {
        const old = book.addWorksheet("Last year", { state: "hidden" });
        old.getCell("A1").value = "Old total";
        old.getCell("B1").value = 6_100_000;
      }),
    ],
    ["formula-without-result.xlsx", await sheet([[...DAYTON.slice(0, 7), { formula: "4000000+1000000" }, 2_200_000]])],
    ["merged-cells.xlsx", await sheet([DAYTON, TOLEDO], (page) => page.mergeCells("B5:B6"))],
    [
      "two-locations-in-one-row.xlsx",
      await sheet([["410 Foundry Row, Dayton, OH 45402 and 77 Canal Street, Toledo, OH 43604", "OH", "Masonry", 1998, 72000, "Metal stamping", "Yes", 8_100_000, 3_600_000]]),
    ],
    [
      "outside-the-us.xlsx",
      await sheet([DAYTON, ["2200 Ouellette Avenue, Windsor, Ontario N8X 1L7, Canada", "Ontario", "Masonry", 1995, 28000, "Warehouse", "Yes", "CAD 3,900,000", "CAD 1,200,000"]]),
    ],
    [
      "150-locations.xlsx",
      await sheet(
        Array.from({ length: 150 }, (_, index) => [
          `${100 + index} Granary Road, Dayton, OH 45402`,
          "OH",
          "Masonry",
          1960 + (index % 60),
          10_000 + index * 100,
          "Storage",
          index % 2 ? "Yes" : "No",
          200_000 + index * 1_000,
          50_000,
        ]),
      ),
    ],
    ["password.pdf", await form("Commercial insurance application", application("Whitmore Stamping LLC"), { userPassword: "whitmore", ownerPassword: "whitmore" })],
    ["corrupt.pdf", new Uint8Array([...strToU8("%PDF-1.4\n"), ...whole.slice(900, 1500)])],
    ["scan.pdf", await pdf((doc) => void doc.rect(60, 60, 480, 600).fill("#f1f1f1").rect(90, 100, 300, 14).fill("#555555").rect(90, 140, 220, 14).fill("#555555"))],
    [
      "word-file.docx",
      zipSync({
        "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
        "word/document.xml": strToU8(
          '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Application for Whitmore Stamping LLC</w:t></w:r></w:p></w:body></w:document>',
        ),
      }, { mtime: new Date(2026, 0, 1) }),
    ],
    ["no-attachments.json", email("no-attachments", "New submission: Whitmore Stamping LLC", "Good morning,\n\nPlease quote property cover for Whitmore Stamping LLC. Cover should start on February 1, 2027.\n\nThe forms will follow.")],
    ["whitmore-application.pdf", whole],
    ["corbel-application.pdf", await form("Commercial insurance application", application("Corbel Glassworks Inc", [["What the business does", "Glass bottles"], ["Owner", "Ines Corbel"], ["Annual sales", "$7,900,000"]]))],
    [
      "two-businesses.json",
      email("two-businesses", "Two new submissions", "Good morning,\n\nTwo separate clients this time: Whitmore Stamping LLC and Corbel Glassworks Inc. Each application is attached.", ["whitmore-application.pdf", "corbel-application.pdf"]),
    ],
    ["half-an-answer.json", email("half-an-answer", "Re: New submission", "The Dayton building was built in 1998. I'm still waiting for the client on the sprinklers.", [], "<query@tarnfield.example.com>")],
    ["see-attached.json", email("see-attached", "Re: New submission", "Please see attached for the answers.", [], "<query@tarnfield.example.com>")],
    ["dated-last-year.pdf", await form("Commercial insurance application", application("Whitmore Stamping LLC", [["Cover start date", "February 1, 2026"], ["Date signed", "December 18, 2025"]]))],
    ["other-spelling.pdf", await form("Commercial insurance application", application("Whitmoor Stamping LLC"))],
  ];
  return new Map(files);
}
