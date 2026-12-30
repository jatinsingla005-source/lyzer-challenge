import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dollarsFrom } from "@/domain/amounts";
import { peopleNeeded } from "@/domain/capacity";
import { decisionQueue } from "@/domain/decision-queue";
import type { Guide } from "@/domain/guide";
import { linksFor } from "@/domain/navigation";
import type { Role } from "@/domain/people";
import { currentTexts, readRuleForm } from "@/domain/rule-form";
import { searchFiles } from "@/domain/search";
import type { FileRow } from "@/domain/views";

type Details = NonNullable<FileRow["details"]>;
const row = (reference: string, changes: Partial<Omit<FileRow, "details">> = {}, details: Partial<Details> = {}): FileRow => ({
  id: reference,
  reference,
  people: { assistant: "Maya", underwriter: "Daniel", senior: null },
  receivedAt: "2026-12-28T10:00:00Z",
  deadline: "2026-12-30",
  urgent: false,
  waitingDays: 0,
  isNew: false,
  status: "with_underwriter",
  statusName: "With underwriter",
  mine: true,
  insuredName: "Café Noir Bakery",
  details: { brokerFirm: "Harbor Brokers", group: "strong_fit", policy: "none", closedReason: null, totalValue: 1_000_000, replyNotSent: false, ...details },
  ...changes,
});

describe("the order of the decision queue", () => {
  it("goes by group, then the soonest deadline, then the largest value, with an unknown value first", () => {
    const { toDecide } = decisionQueue("underwriter", [
      row("fit-small"),
      row("fit-large", {}, { totalValue: 9_000_000 }),
      row("fit-unknown", {}, { totalValue: null }),
      row("fit-soon", { deadline: "2026-12-29" }),
      row("judgment", {}, { group: "needs_judgment" }),
      row("decline", { deadline: "2027-01-05" }, { group: "likely_decline" }),
      row("referral", {}, { group: "needs_referral" }),
    ]);
    expect(toDecide.map(({ group, files }) => [group, ...files.map(({ reference }) => reference)])).toEqual([
      ["likely_decline", "decline"],
      ["needs_referral", "referral"],
      ["needs_judgment", "judgment"],
      ["strong_fit", "fit-soon", "fit-unknown", "fit-large", "fit-small"],
    ]);
  });

  it("gives a senior underwriter only what was referred to them", () => {
    const { toDecide, others } = decisionQueue("senior_underwriter", [row("theirs"), row("referred", { status: "with_senior" })]);
    expect(toDecide.flatMap(({ files }) => files.map(({ reference }) => reference))).toEqual(["referred"]);
    expect(others.map(({ reference }) => reference)).toEqual(["theirs"]);
  });

  it("S42 keeps a decided file in the queue of the person who decided until the broker is told", () => {
    const decided = { status: "decided", statusName: "Decided" } as const;
    const { toReply, others } = decisionQueue("underwriter", [
      row("not-told", decided, { replyNotSent: true }),
      row("told", decided),
      row("somebody-elses", { ...decided, mine: false }, { replyNotSent: true }),
    ]);
    expect(toReply.map(({ reference }) => reference)).toEqual(["not-told"]);
    expect(others.map(({ reference }) => reference)).toEqual(["told", "somebody-elses"]);
  });
});

describe("search", () => {
  const files = [row("TCI-2026-0001"), row("TCI-2026-0002", { insuredName: "Orrin Cold Storage" }, { brokerFirm: "Lake Street Agency" })];
  const found = (query: string) => searchFiles(files, query).map(({ reference }) => reference);

  it.each([
    ["business", "orrin", ["TCI-2026-0002"]],
    ["broker", "harbor", ["TCI-2026-0001"]],
    ["reference", "0002", ["TCI-2026-0002"]],
    ["words in any order, without accents", "  BAKERY cafe ", ["TCI-2026-0001"]],
    ["words that match different files", "orrin harbor", []],
    ["nothing typed", "  ", []],
  ])("S53 finds a file by %s", (_what, query, expected) => expect(found(query)).toEqual(expected));

  it("never finds a name the server left out", () => {
    const hidden = row("TCI-2026-0003");
    delete hidden.insuredName;
    delete hidden.details;
    expect(searchFiles([hidden], "bakery")).toEqual([]);
    expect(searchFiles([hidden], "0003")).toHaveLength(1);
  });
});

it.each([
  [10, 2],
  [20, 4],
  [30, 6],
  [45, 9],
])("%i minutes a file needs %i people", (minutes, people) => expect(peopleNeeded(minutes)).toBe(people));

it.each<[Role, string[]]>([
  ["assistant", ["Submissions", "Rules"]],
  ["underwriter", ["Decisions", "Rules"]],
  ["senior_underwriter", ["Decisions", "Rules"]],
  ["compliance_lead", ["Holds", "Records", "Results", "Rules"]],
  ["operations_head", ["Submissions", "People", "Results", "Rules"]],
  ["chief_underwriting_officer", ["Records", "People", "Results", "Rules"]],
])("%s gets links only to screens they can use", (role, labels) => {
  expect(linksFor({ kind: "person", id: "p", workspaceId: "w", name: "P", role, authorityLimit: null }).map(({ label }) => label)).toEqual(labels);
});

describe("the rule change form", () => {
  const guide = JSON.parse(readFileSync("data/guide/appetite-v1.json", "utf8")) as Guide;
  const typed = (changes: Record<string, string>) => readRuleForm(guide, { ...currentTexts(guide), ...changes });

  it("sends nothing when nothing changed", () => expect(typed({})).toEqual({ changes: {}, errors: {} }));

  it("sends only the rule that changed, with its other values kept", () => {
    const { changes, errors } = typed({ "J01.maxAgeYears": "50" });
    expect(errors).toEqual({});
    expect(changes).toEqual({ J01: { ...guide.rules.J01.values, maxAgeYears: 50 } });
  });

  it.each([
    ["R01.limitDollars", "-5"],
    ["R01.limitDollars", "lots"],
    ["R01.limitDollars", "0"],
    ["J01.maxAgeYears", "4.5"],
    ["A01.states", "Ohio"],
    ["A01.states", " "],
  ])("refuses %s as %j, beside that value", (field, text) => expect(Object.keys(typed({ [field]: text }).errors)).toEqual([field]));
});

it.each([
  ["$25,000,000", 25_000_000],
  ["25000000", 25_000_000],
  ["2,50,000", null],
  ["1e6", null],
  ["99999999999999999999", null],
])("reads %s as %s dollars", (text, dollars) => expect(dollarsFrom(text)).toBe(dollars));
