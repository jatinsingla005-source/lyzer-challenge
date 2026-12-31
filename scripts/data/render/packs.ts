import type { Style } from "./pdf";

export type PackLayoutId = "D" | "E";
type ScheduleField =
  | "number" | "building" | "name" | "address" | "state" | "county" | "use" | "iso" | "construction" | "stories" | "yearBuilt"
  | "lastUpdateYear" | "floorArea" | "sprinklers" | "protectionClass" | "buildingValue" | "contentsValue" | "total" | "perFoot" | "comment";

/** What differs from one broker, or one insurer, to the next. */
export interface Pack {
  style: Style;
  values: {
    sheet: string;
    title: string;
    /** Rows of notes between the title and the headings. */
    remarks: string[];
    columns: [ScheduleField, string][];
    sprinklers: Record<"yes" | "partial" | "no", string>;
  };
  claims: {
    title: string;
    valuedOn: string;
    from: string;
    none: string;
    columns: Record<"number" | "date" | "reported" | "status" | "location" | "cause" | "paid" | "expense" | "reserve" | "amount", string>;
  };
}

const HELVETICA = { font: "Helvetica", bold: "Helvetica-Bold", labelWidth: 92, banner: "plain" as const };

/** Two brokers' habits. The forms are our own, and ask what the industry's forms ask. */
export const PACKS: Record<PackLayoutId, Pack> = {
  D: {
    style: { ...HELVETICA, accent: "#1f2937", shade: "#dfe5ea" },
    values: {
      sheet: "SOV",
      title: "Statement of values",
      remarks: ["100% replacement cost, as given by the insured. Business income is not requested."],
      columns: [
        ["number", "Loc #"], ["building", "Bldg #"], ["name", "Location name"], ["address", "Address"], ["state", "ST"], ["county", "County"],
        ["use", "Occupancy"], ["iso", "ISO class"], ["construction", "Construction"], ["stories", "# Stories"], ["yearBuilt", "Yr Built"],
        ["lastUpdateYear", "Roof Yr"], ["floorArea", "Sq Ft"], ["sprinklers", "Sprinklered"], ["protectionClass", "Prot Class"],
        ["buildingValue", "Building"], ["contentsValue", "Contents"], ["total", "TIV"], ["comment", "Comments"],
      ],
      sprinklers: { yes: "Yes", partial: "Partial", no: "No" },
    },
    claims: {
      title: "Policy loss run",
      valuedOn: "Valuation date",
      from: "Loss period from",
      none: "No claims reported this term.",
      columns: {
        number: "Claim no.", date: "Loss date", reported: "Reported", status: "Status", location: "Loc", cause: "Cause",
        paid: "Loss paid", expense: "Expense paid", reserve: "Reserve", amount: "Total incurred",
      },
    },
  },
  E: {
    style: { ...HELVETICA, accent: "#0f5c4d", shade: "#e3ece9" },
    values: {
      sheet: "Schedule",
      title: "Property schedule",
      remarks: ["Values are replacement cost and were reviewed with the client this month.", "Please call before relying on last year's schedule."],
      columns: [
        ["number", "Loc"], ["address", "Location address"], ["state", "State"], ["floorArea", "Area (SF)"], ["yearBuilt", "YR BLT"],
        ["stories", "Stories"], ["construction", "Const type"], ["iso", "ISO"], ["use", "Occ"], ["lastUpdateYear", "Roof updated"],
        ["sprinklers", "Sprk Y/N"], ["protectionClass", "PC"], ["buildingValue", "Bldg limit"], ["contentsValue", "BPP limit"],
        ["total", "Loc total"], ["perFoot", "Bldg $/SF"], ["comment", "Remarks"],
      ],
      sprinklers: { yes: "Y", partial: "Partial", no: "N" },
    },
    claims: {
      title: "Loss experience report",
      valuedOn: "Losses valued as of",
      from: "Experience from",
      none: "No claims in this policy term.",
      columns: {
        number: "Claim #", date: "Date of loss", reported: "Date reported", status: "O/C", location: "Loc", cause: "Description of loss",
        paid: "Paid", expense: "Expenses", reserve: "Outstanding", amount: "Total incurred",
      },
    },
  },
};
