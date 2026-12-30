import { formatDate } from "../../../src/domain/dates";
import type { CaseTruth } from "../../../src/domain/case-truth";
import { type PackLayoutId, PACKS } from "./packs";
import type { Style } from "./pdf";

type LayoutId = Exclude<CaseTruth["layout"], PackLayoutId>;
type ApplicationField = "name" | "operations" | "owner" | "sales" | "start" | "total" | "firm" | "contact" | "claimsCount" | "claimsTotal";
type LocationField = "number" | "address" | "construction" | "yearBuilt" | "lastUpdateYear" | "use";
type ValuesField = "state" | "address" | "construction" | "yearBuilt" | "floorArea" | "sprinklers" | "buildingValue" | "contentsValue" | "total";
type ClaimField = "date" | "cause" | "claimant" | "amount" | "status";
type Labels<Field extends string> = [Field, string][];

export interface Layout {
  style: Style;
  date: (iso: string) => string;
  money: (dollars: number) => string;
  application: {
    title: string;
    sections: ({ heading: string; fields: Labels<ApplicationField> } | { heading: string; locations: Labels<LocationField> })[];
    /** One table, or a block of lines for each location. */
    locationsAs: "table" | "blocks";
    note: string;
  };
  values: {
    sheet: string;
    title: string;
    insured: string;
    /** One row for each location, or one column. */
    locationsAs: "rows" | "columns";
    columns: Labels<ValuesField>;
    sprinklers: Record<"yes" | "partial" | "no", string>;
  };
  claims: {
    title: string;
    insured: string;
    from: string;
    valuedOn: string;
    count: string;
    none: string;
    columns: Labels<ClaimField>;
    claimsAs: "table" | "blocks";
    status: Record<"open" | "closed", string>;
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dollars = (amount: number) => amount.toLocaleString("en-US");

/** Our own forms. They ask for what an insurer needs, and copy nobody else's. */
export const LAYOUTS: Record<LayoutId, Layout> = {
  A: {
    style: { font: "Helvetica", bold: "Helvetica-Bold", accent: "#1e3a5f", banner: "band", labelWidth: 150 },
    date: formatDate,
    money: (amount) => `$${dollars(amount)}`,
    application: {
      title: "Commercial insurance application",
      sections: [
        {
          heading: "Applicant",
          fields: [
            ["name", "Legal name"],
            ["operations", "What the business does"],
            ["owner", "Owner"],
            ["sales", "Annual sales"],
          ],
        },
        {
          heading: "Cover requested",
          fields: [
            ["start", "Cover start date"],
            ["total", "Total insured value"],
            ["firm", "Broker"],
            ["contact", "Broker contact"],
          ],
        },
        {
          heading: "Locations",
          locations: [
            ["number", "No."],
            ["address", "Address"],
            ["construction", "Building type"],
            ["yearBuilt", "Year built"],
            ["lastUpdateYear", "Last major update"],
            ["use", "Use"],
          ],
        },
        {
          heading: "Claims in the last five years",
          fields: [
            ["claimsCount", "Number of claims"],
            ["claimsTotal", "Total cost of claims"],
          ],
        },
      ],
      locationsAs: "table",
      note: "The applicant confirms these answers are complete and true to the best of their knowledge.",
    },
    values: {
      sheet: "Locations",
      title: "Locations and values",
      insured: "Insured",
      locationsAs: "rows",
      columns: [
        ["address", "Address"],
        ["state", "State"],
        ["construction", "Building type"],
        ["yearBuilt", "Year built"],
        ["floorArea", "Floor area (sq ft)"],
        ["sprinklers", "Sprinklers"],
        ["buildingValue", "Building value"],
        ["contentsValue", "Contents value"],
        ["total", "Location total"],
      ],
      sprinklers: { yes: "Yes", partial: "Partial", no: "No" },
    },
    claims: {
      title: "Claims history",
      insured: "Insured",
      from: "History starts",
      valuedOn: "Correct as of",
      count: "Number of claims",
      none: "No claims were reported in this period.",
      columns: [
        ["date", "Date of loss"],
        ["cause", "Cause"],
        ["claimant", "Claimant"],
        ["status", "Status"],
        ["amount", "Total cost"],
      ],
      claimsAs: "table",
      status: { open: "Open", closed: "Closed" },
    },
  },
  B: {
    style: { font: "Helvetica", bold: "Helvetica-Bold", accent: "#0f5c4d", banner: "rule", labelWidth: 175 },
    date: (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`,
    money: (amount) => `$${dollars(amount)}`,
    application: {
      title: "Property risk proposal",
      sections: [
        {
          heading: "Submitted by",
          fields: [
            ["firm", "Brokerage"],
            ["contact", "Account manager"],
          ],
        },
        {
          heading: "The business",
          fields: [
            ["name", "Named insured"],
            ["owner", "Principal"],
            ["operations", "Nature of operations"],
            ["sales", "Gross annual revenue"],
          ],
        },
        {
          heading: "Loss record, past five years",
          fields: [
            ["claimsCount", "Losses reported"],
            ["claimsTotal", "Total paid and reserved"],
          ],
        },
        {
          heading: "Premises",
          locations: [
            ["address", "Premises"],
            ["use", "Occupied as"],
            ["construction", "Construction class"],
            ["yearBuilt", "Built in"],
            ["lastUpdateYear", "Roof, wiring or plumbing renewed"],
          ],
        },
        {
          heading: "Program",
          fields: [
            ["start", "Proposed effective date"],
            ["total", "Total sum insured"],
          ],
        },
      ],
      locationsAs: "blocks",
      note: "Prepared by the brokerage from information supplied by the client.",
    },
    values: {
      sheet: "SOV",
      title: "Statement of values",
      insured: "Named insured",
      locationsAs: "rows",
      columns: [
        ["state", "ST"],
        ["address", "Premises"],
        ["buildingValue", "Bldg $"],
        ["contentsValue", "Contents $"],
        ["total", "Bldg + contents $"],
        ["floorArea", "Sq ft"],
        ["construction", "Construction class"],
        ["yearBuilt", "Yr built"],
        ["sprinklers", "Sprinklered"],
      ],
      sprinklers: { yes: "Fully", partial: "Partly", no: "None" },
    },
    claims: {
      title: "Loss run",
      insured: "Named insured",
      from: "Experience period from",
      valuedOn: "Valuation date",
      count: "Losses in period",
      none: "No losses on record.",
      columns: [
        ["amount", "Incurred"],
        ["date", "Loss date"],
        ["status", "Status"],
        ["cause", "Description"],
        ["claimant", "Claimant"],
      ],
      claimsAs: "table",
      status: { open: "Open", closed: "Closed" },
    },
  },
  C: {
    style: { font: "Times-Roman", bold: "Times-Bold", accent: "#5b2333", banner: "plain", labelWidth: 235 },
    date: (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`,
    money: (amount) => `USD ${dollars(amount)}`,
    application: {
      title: "Buildings and contents questionnaire",
      sections: [
        {
          heading: "Part 1. When and how much",
          fields: [
            ["start", "1.1 When should the policy begin?"],
            ["total", "1.2 What is everything worth in total?"],
          ],
        },
        {
          heading: "Part 2. Past losses",
          fields: [
            ["claimsCount", "2.1 How many losses in the last five years?"],
            ["claimsTotal", "2.2 What did they cost altogether?"],
          ],
        },
        {
          heading: "Part 3. Your sites",
          locations: [
            ["number", "Site"],
            ["use", "What happens here"],
            ["yearBuilt", "Built"],
            ["lastUpdateYear", "Refurbished"],
            ["construction", "Walls and frame"],
            ["address", "Where it is"],
          ],
        },
        {
          heading: "Part 4. About you",
          fields: [
            ["name", "4.1 What is your registered business name?"],
            ["owner", "4.2 Who owns the business?"],
            ["operations", "4.3 What do you do?"],
            ["sales", "4.4 What are your yearly sales?"],
            ["firm", "4.5 Who is placing this for you?"],
            ["contact", "4.6 Who should we speak to there?"],
          ],
        },
      ],
      locationsAs: "table",
      note: "Answered on behalf of the business named in part 4.",
    },
    values: {
      sheet: "Site values",
      title: "What each site is worth",
      insured: "Business",
      locationsAs: "columns",
      columns: [
        ["address", "Where it is"],
        ["state", "State code"],
        ["buildingValue", "Rebuild cost (USD)"],
        ["contentsValue", "Stock and equipment (USD)"],
        ["total", "Site total (USD)"],
        ["yearBuilt", "Built"],
        ["floorArea", "Square feet"],
        ["construction", "Walls and frame"],
        ["sprinklers", "Fire sprinklers"],
      ],
      sprinklers: { yes: "Throughout", partial: "In part", no: "Not fitted" },
    },
    claims: {
      title: "Statement of past losses",
      insured: "Policyholder",
      from: "Covering losses since",
      valuedOn: "Figures checked on",
      count: "Losses recorded",
      none: "Nothing has been recorded since that date.",
      columns: [
        ["cause", "What happened"],
        ["date", "When"],
        ["amount", "Cost to date"],
        ["status", "Position"],
        ["claimant", "Paid to"],
      ],
      claimsAs: "blocks",
      status: { open: "Still open", closed: "Settled" },
    },
  },
};

/** How a layout writes yes, partial and no in the sprinklers column. */
export const sprinklerWords = (layout: CaseTruth["layout"]) => (layout === "D" || layout === "E" ? PACKS[layout].values : LAYOUTS[layout].values).sprinklers;
