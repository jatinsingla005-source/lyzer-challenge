import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { actionsFor } from "@/domain/action-list";
import { dollarsFrom } from "@/domain/amounts";
import { capacityRows, peopleNeeded } from "@/domain/capacity";
import { differsFromAdvice, reasonFromAdvice } from "@/domain/advice";
import { byRecommendation, decisionQueue, isFinished, summaryOf } from "@/domain/decision-queue";
import type { Guide } from "@/domain/guide";
import { linksFor, WORKS_IN_REPORTS } from "@/domain/navigation";
import type { Role } from "@/domain/people";
import { currentTexts, readRuleForm } from "@/domain/rule-form";
import { factSections } from "@/domain/fact-list";
import { describeEvent } from "@/domain/record";
import { searchFiles } from "@/domain/search";
import type { FileRow } from "@/domain/views";

type Details = NonNullable<FileRow["details"]>;
const row = (reference: string, changes: Partial<Omit<FileRow, "details">> = {}, details: Partial<Details> = {}): FileRow => ({
  id: reference,
  reference,
  people: { assistant: "Maya", underwriter: "Daniel", senior: null },
  receivedAt: "2026-12-28T10:00:00Z",
  receivedOn: "2026-12-28",
  daysOpen: 1,
  waitingDays: 0,
  isNew: false,
  status: "with_underwriter",
  statusName: "With underwriter",
  mine: true,
  insuredName: "Café Noir Bakery",
  details: { brokerFirm: "Harbor Brokers", group: "strong_fit", policy: "none", closedReason: null, totalValue: 1_000_000, replyNotSent: false, standsOut: [], recommends: null, decision: null, newMessage: false, news: null, firstGap: null, decidedBy: null, decidedAt: null, repliedAt: null, ...details },
  ...changes,
});

describe("the order of the decision queue", () => {
  it("goes by group, then the longest open, then the largest value, with an unknown value first", () => {
    const { toDecide } = decisionQueue("underwriter", [
      row("fit-small"),
      row("fit-large", {}, { totalValue: 9_000_000 }),
      row("fit-unknown", {}, { totalValue: null }),
      row("fit-old", { daysOpen: 2 }),
      row("judgment", {}, { group: "needs_judgment" }),
      row("decline", { daysOpen: 0 }, { group: "likely_decline" }),
      row("referral", {}, { group: "needs_referral" }),
    ]);
    expect(toDecide.map(({ group, files }) => [group, ...files.map(({ reference }) => reference)])).toEqual([
      ["likely_decline", "decline"],
      ["needs_referral", "referral"],
      ["needs_judgment", "judgment"],
      ["strong_fit", "fit-old", "fit-unknown", "fit-large", "fit-small"],
    ]);
  });

  it("gives a senior underwriter only what was referred to them", () => {
    const { toDecide, elsewhere } = decisionQueue("senior_underwriter", [row("theirs"), row("referred", { status: "with_senior" })]);
    expect(toDecide.flatMap(({ files }) => files.map(({ reference }) => reference))).toEqual(["referred"]);
    expect(elsewhere.map(({ reference }) => reference)).toEqual(["theirs"]);
  });

  it("S42 keeps a decided file in the queue of the person who decided until the broker is told", () => {
    const decided = { status: "decided", statusName: "Decided" } as const;
    const { toReply, elsewhere, finished } = decisionQueue("underwriter", [
      row("not-told", decided, { replyNotSent: true }),
      row("told", decided),
      row("somebody-elses", { ...decided, mine: false }, { replyNotSent: true }),
    ]);
    expect(toReply.map(({ reference }) => reference)).toEqual(["not-told"]);
    expect(elsewhere.map(({ reference }) => reference)).toEqual(["somebody-elses"]);
    expect(finished.map(({ reference }) => reference)).toEqual(["told"]);
  });

  it("S31, S39 keeps files that will come back apart from finished ones, and points out a new message", () => {
    const queue = decisionQueue("underwriter", [
      row("sent-back", { status: "needs_information" }),
      row("asked", { status: "waiting_for_broker" }),
      row("closed", { status: "closed" }),
      row("wrote-again", { status: "decided" }, { newMessage: true }),
    ]);
    expect(queue.elsewhere.map(({ reference }) => reference)).toEqual(["sent-back", "asked"]);
    expect(queue.finished.map(({ reference }) => reference)).toEqual(["closed", "wrote-again"]);
    expect(queue.wroteAgain.map(({ reference }) => reference)).toEqual(["wrote-again"]);
  });

  it("adds up what is waiting, and says when a value isn't known", () => {
    const queue = decisionQueue("underwriter", [
      row("one", { daysOpen: 0 }, { totalValue: 6_600_000 }),
      row("two", { daysOpen: 4 }, { totalValue: 9_800_000 }),
      row("three", {}, { totalValue: null }),
      row("elsewhere", { status: "with_senior", daysOpen: 30 }, { totalValue: 1 }),
    ]);
    expect(summaryOf(queue)).toEqual({ waiting: 3, value: 16_400_000, unknownValues: 1, longest: 4 });
    expect(summaryOf(decisionQueue("underwriter", []))).toEqual({ waiting: 0, value: 0, unknownValues: 0, longest: null });
  });
});

it("keeps what's still open apart from what's finished, and a decision nobody told the broker about is open", () => {
  const files = [row("open"), row("not-told", { status: "decided" }, { replyNotSent: true }), row("told", { status: "decided" }), row("closed", { status: "closed" })];
  expect(files.filter(isFinished).map(({ reference }) => reference)).toEqual(["told", "closed"]);
});

describe("the underwriter's columns", () => {
  const columns = (files: FileRow[]) =>
    byRecommendation(decisionQueue("underwriter", files)).map(({ recommendation, files: each }) => [recommendation, ...each.map(({ reference }) => reference)]);

  it("are always quote, refer and decline, each in the order to work through it", () => {
    expect(columns([])).toEqual([["quote"], ["refer"], ["decline"]]);
    expect(
      columns([
        row("small", {}, { recommends: "quote" }),
        row("large", {}, { recommends: "quote", totalValue: 9_000_000 }),
        row("old", { daysOpen: 2 }, { recommends: "quote" }),
        row("judgment", {}, { recommends: "quote", group: "needs_judgment" }),
        row("no", {}, { recommends: "decline" }),
      ]),
    ).toEqual([["quote", "judgment", "old", "large", "small"], ["refer"], ["decline", "no"]]);
  });

  it("gain a fourth only for reports without a recommendation, so none goes missing", () => {
    expect(columns([row("by-hand"), row("up", {}, { recommends: "refer" })])).toEqual([["quote"], ["refer", "up"], ["decline"], [null, "by-hand"]]);
  });

  it("hold only what waits for a decision", () => {
    expect(columns([row("done", { status: "closed" }, { recommends: "quote" })])).toEqual([["quote"], ["refer"], ["decline"]]);
  });
});

describe("the assistant's list of things to do", () => {
  const missing = (reference: string, daysOpen = 1, details: Partial<Details> = {}) =>
    row(reference, { status: "needs_information", daysOpen }, { firstGap: "Year built is missing for Akron.", ...details });
  const listed = (files: FileRow[], emails = 0) => actionsFor(files, emails).map(({ kind, file }) => (file ? `${kind} ${file.reference}` : kind));

  it("puts people's answers and questions first, then failures, missing details, finished reports and other emails", () => {
    const files = [
      row("ready", { status: "ready_to_send", daysOpen: 9 }),
      missing("newer", 1),
      missing("older", 3),
      row("failed", { status: "failed", daysOpen: 0 }),
    ];
    expect(listed(files, 2)).toEqual(["failed failed", "missing older", "missing newer", "ready ready", "emails"]);
    expect(listed([...files, missing("asked", 0, { news: "asked" }), row("replied", { status: "ready_to_send", daysOpen: 3 }, { news: "replied" })])).toEqual([
      "replied replied",
      "asked asked",
      "failed failed",
      "missing older",
      "missing newer",
    ]);
  });

  it("leaves out what waits for the agents, the broker or somebody else", () => {
    const others = ["received", "preparing", "waiting_for_broker", "with_underwriter", "with_senior", "compliance_hold", "decided", "closed"] as const;
    expect(listed(others.map((status) => row(status, { status })))).toEqual([]);
  });

  it("says in words what each one needs", () => {
    const files = [
      missing("gap"),
      row("ready", { status: "ready_to_send" }),
      row("failed", { status: "failed" }),
      missing("asked", undefined, { news: "asked", firstGap: null }),
      row("replied", { status: "ready_to_send" }, { news: "replied" }),
    ];
    const said = Object.fromEntries(actionsFor(files, 0).map(({ file, text }) => [file!.reference, text]));
    expect(said).toEqual({
      gap: "Year built is missing for Akron.",
      ready: "Ready to send",
      failed: "Couldn't be prepared",
      asked: "Daniel asked a question",
      replied: "The broker replied. Ready to send",
    });
    expect(actionsFor([missing("both", undefined, { news: "replied" })], 0)[0]!.text).toBe("The broker replied. Year built is missing for Akron.");
    expect(actionsFor([], 1)).toEqual([{ kind: "emails", file: null, text: "1 other email to sort" }]);
    expect(actionsFor([], 3)[0]!.text).toBe("3 other emails to sort");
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
  ["assistant", ["Home", "Cases", "Approvals", "Reports", "Settings"]],
  ["underwriter", ["Home", "Cases", "Approvals", "Reports", "Settings"]],
  ["senior_underwriter", ["Decisions", "Rules"]],
  ["compliance_lead", ["Holds", "Records", "Results", "Rules"]],
  ["operations_head", ["Submissions", "People", "Results", "Rules"]],
  ["chief_underwriting_officer", ["Records", "People", "Results", "Rules"]],
])("%s gets links only to screens they can use", (role, labels) => {
  const links = linksFor({ kind: "person", id: "p", workspaceId: "w", name: "P", role, authorityLimit: null });
  expect(links.map(({ label }) => label)).toEqual(labels);
  // Everyone can read the rules. The two busiest roles find them under their name.
  expect(labels.includes("Rules")).toBe(!WORKS_IN_REPORTS.includes(role));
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

describe("the people needed", () => {
  const measured = (minutes: number | null) => capacityRows(minutes).filter((row) => row.measured);

  it("uses the measured time once it's long enough to be real work", () => {
    expect(measured(12.4)).toEqual([{ minutes: 12, people: 3, measured: true }]);
    expect(capacityRows(12.4).map(({ minutes }) => minutes)).toEqual([10, 12, 20, 30, 45]);
    expect(measured(20)).toEqual([{ minutes: 20, people: 4, measured: true }]);
  });

  it.each([null, 0.2, 4.9])("leaves out a measured time of %s minutes", (minutes) => {
    expect(capacityRows(minutes)).toEqual([10, 20, 30, 45].map((each) => ({ minutes: each, people: peopleNeeded(each), measured: false })));
  });
});

describe("whether a decision differs from the AI's advice", () => {
  it.each([
    ["the same", "quote", "quote", "underwriter", false],
    ["the opposite", "quote", "decline", "underwriter", true],
    ["declined instead of referred", "refer", "decline", "underwriter", true],
    ["referred as advised, then decided by the senior underwriter", "refer", "quote", "senior_underwriter", null],
    ["the senior underwriter against the advice", "quote", "decline", "senior_underwriter", true],
    ["no advice", undefined, "quote", "underwriter", null],
  ] as const)("%s", (_what, advised, decided, role, expected) => expect(differsFromAdvice(advised, decided, role)).toBe(expected));
});

describe("the reason kept for a decision nobody wrote a note for", () => {
  it.each([
    ["quote", "quote", "underwriter", "Agreed with the agent, which recommended quoting it."],
    ["decline", "decline", "underwriter", "Agreed with the agent, which recommended declining it."],
    ["refer", "refer", "underwriter", "Agreed with the agent, which recommended referring it."],
    ["quote", "decline", "underwriter", "Went against the agent, which recommended quoting it."],
    ["refer", "decline", "underwriter", "Went against the agent, which recommended referring it."],
    ["quote", "refer", "underwriter", "Went against the agent, which recommended quoting it."],
    ["refer", "quote", "senior_underwriter", "The agent recommended a referral, and left this decision to a senior underwriter."],
    [undefined, "quote", "underwriter", "There was no recommendation from the agent."],
  ] as const)("advice %s, decided %s by the %s", (advised, decided, role, expected) => expect(reasonFromAdvice(advised, decided, role)).toBe(expected));
});

describe("the owner's name", () => {
  const ownerLine = (value: string) => factSections([{ key: "insured.owner", values: [{ value, sources: ["D1-P1-L4"] }] }])[0]!.lines[0]!.value;

  it("says why it's hidden when the owner is also a claimant", () => expect(ownerLine("Claimant 1")).toBe("Hidden, because the owner is also claimant 1"));
  it("is shown otherwise", () => expect(ownerLine("Ana Diaz")).toBe("Ana Diaz"));
});

describe("the record in words", () => {
  it("shows a decision's conditions, and when it differs from the AI", () => {
    const note = (details: object) => describeEvent("decision.recorded", { decision: "quote", reason: "A sound risk.", ...details }).note;
    expect(note({ conditions: "A roof inspection.", differsFromAgent: true })).toBe("A sound risk.\nConditions: A roof inspection.\nThis differs from what the AI recommended.");
    expect(note({ conditions: null, differsFromAgent: false })).toBe("A sound risk.");
    // A reason we filled in already says it went against the agent.
    expect(note({ reason: "Went against the agent.", automatic: true, differsFromAgent: true })).toBe("Went against the agent.");
  });

  it("shows what the AI recommended, why, and what the second agent made of it", () => {
    const details = { recommendation: "refer", finding: "Five large hotels.", reasons: [{ text: "The total is above the limit.", sources: ["R01"] }, { text: "The hotels are modern.", sources: ["D1-P1-L4"] }], concerns: [] };
    expect(describeEvent("recommendation.written", { ...details, checker: { status: "agreed", points: [] } })).toEqual({
      title: "Recommended referring it to a senior underwriter",
      note: "Five large hotels.\nWhy:\n- The total is above the limit.\n- The hotels are modern.\nA second AI agent checked this and agreed.",
    });
    expect(describeEvent("recommendation.written", { ...details, checker: { status: "disagreed", points: [{ text: "It's older.", agrees: false }] } }).note).toContain("A second AI agent disagreed: It's older.");
    expect(describeEvent("recommendation.written", { ...details, checker: { status: "not_checked", points: [] } }).note).toContain("This wasn't double-checked.");
  });
});
