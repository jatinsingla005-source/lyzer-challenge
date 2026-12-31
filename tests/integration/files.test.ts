import { randomUUID } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handoverOf } from "@/domain/handover";
import { draftQuestion } from "@/domain/letters";
import type { Status } from "@/domain/statuses";
import type { FullView } from "@/domain/views";
import { type PolicySystem, standInPolicySystem } from "@/policy-system";
import { auditTrail } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { decisions, decisionTimings, documents, emails, facts, pastCases, recommendations, ruleResults, submissions } from "@/server/database/schema";
import { defaultServices, performAction } from "@/server/files/actions";
import { type Submission } from "@/server/files/change";
import { receiveEmail } from "@/server/files/inbox";
import { retryPolicy } from "@/server/files/policy";
import { applyRules, contextFor, failPreparation, guideFor } from "@/server/files/preparation";
import { listFiles, readAudit, readFile } from "@/server/files/read";
import { listOtherEmails, sortEmail } from "@/server/files/sorting";
import { recordViewing } from "@/server/files/viewing";
import { deadlineFor } from "@/domain/working-time";
import { type IncomingEmail, sampleEmail } from "@/server/workspaces/reference-data";
import { factsWith } from "../support/facts";
import { act, newWorkspace, openTestDatabase, prepare, readyFile, reload, sentFile } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

const letter = { subject: "Your submission", text: "Hello" };
const missingYear = factsWith({ "locations.2.yearBuilt": null });
const above = factsWith({ "locations.1.buildingValue": 14_000_000, "locations.2.buildingValue": 14_000_000, "values.statedTotal": 30_000_000 });

const complete = factsWith({
  "premium.target": 50_000,
  "terms.deductible": 10_000,
  "risk.catastrophe": "no",
  ...Object.fromEntries([1, 2, 3, 4, 5].map((year) => [`policies.${year}.premium`, 40_000])),
  ...Object.fromEntries([1, 2].flatMap((n) => [[`locations.${n}.roofYear`, 2015], [`locations.${n}.wiring`, "2010"], [`locations.${n}.alarms`, "Central station fire alarm"]])),
});

const emailsOf = ({ id }: Submission) => db.select().from(emails).where(eq(emails.submissionId, id)).orderBy(emails.at);

/** An email as the broker might send it. */
const incoming = (changes: Partial<IncomingEmail> = {}): IncomingEmail => ({
  messageId: `<${randomUUID()}@example.com>`,
  inReplyTo: null,
  from: { name: "A broker", email: "someone@unknown.example.com" },
  to: "submissions@tarnfield.example.com",
  subject: "Hello",
  text: "Hello",
  at: new Date(),
  attachments: [],
  ...changes,
});
const receive = (file: Pick<Submission, "workspaceId">, email: IncomingEmail) => db.transaction((tx) => receiveEmail(tx, file.workspaceId, email));
const replyTo = (file: Submission, changes: Partial<IncomingEmail> = {}) =>
  receive(file, incoming({ from: { name: file.brokerContact, email: file.brokerEmail }, subject: `Re: ${file.reference}`, ...changes }));

describe("preparation", () => {
  it.each<[string, Parameters<typeof factsWith>[0], Status, string]>([
    ["a complete file", {}, "ready_to_send", "strong_fit"],
    ["a file with a gap", { "locations.2.yearBuilt": null }, "needs_information", "strong_fit"],
    ["a possible sanctions match", { "insured.name": "Vostrane Trading" }, "compliance_hold", "needs_judgment"],
  ])("sends %s to the right place", async (_, changes, status, group) => {
    const { file } = await newWorkspace(db);
    const prepared = await readyFile(db, file, factsWith(changes));
    expect(prepared).toMatchObject({ status, preparation: 1, preparedAt: expect.any(Date) });
    expect(prepared.group).toBe(group);
    const saved = await db.select().from(ruleResults).where(eq(ruleResults.submissionId, file.id));
    expect(new Set(saved.map(({ guideVersionId }) => guideVersionId))).toEqual(new Set([prepared.guideVersionId]));
  });

  it("S20 asks about a past start date and an old claims history like any other gap", async () => {
    const { file } = await newWorkspace(db);
    const ready = await readyFile(db, file, factsWith({ "cover.start": "2026-01-01", "history.valuedOn": "2026-02-01" }));
    expect(ready.status).toBe("needs_information");
    const query = (await emailsOf(file)).find(({ kind }) => kind === "query")!;
    expect(query.text).toContain("A new start date for cover. The one we have, January 1, 2026, had already passed");
    expect(query.text).toContain("An up-to-date claims history");
  });

  describe("smaller details", () => {
    const TARGET = "The premium the client hopes to pay.";
    const queryOf = async (file: Submission) => (await emailsOf(file)).find(({ kind }) => kind === "query");

    it("are asked for in the same email as the essential ones when the report is on hold", async () => {
      const { file, people } = await newWorkspace(db);
      await readyFile(db, file, missingYear);
      const { text } = (await queryOf(file))!;
      expect(text).toContain("1. For 18 Alder Way, Dayton: the year built.");
      expect(text).toContain(TARGET);
      expect(text.indexOf(TARGET)).toBeGreaterThan(text.indexOf("the year built"));
      expect(await readFile(db, people.assistant, file.id)).toMatchObject({ missing: expect.arrayContaining([expect.objectContaining({ key: "premium.target" })]) });
    });

    it("don't hold a report. Maya and Daniel see what's missing, and she has an email ready", async () => {
      const { file, people } = await newWorkspace(db);
      expect((await readyFile(db, file)).status).toBe("ready_to_send");
      const draft = (await queryOf(file))!;
      expect(draft).toMatchObject({ status: "draft" });
      expect(draft.text).toContain(TARGET);
      expect(draft.text).not.toContain("year built");
      await act(db, people.assistant, "send_to_underwriter", file, {});
      for (const person of [people.assistant, people.underwriter]) {
        const { missing } = (await readFile(db, person, file.id)) as FullView;
        expect(missing.map(({ text }) => text)).toEqual(expect.arrayContaining(["Target premium", "Deductible", "Premiums for the last 5 years"]));
      }
      expect(await readFile(db, people.operations_head, file.id)).not.toHaveProperty("missing");
    });

    it("can be asked for without holding the report", async () => {
      const { file, people } = await newWorkspace(db);
      await readyFile(db, file);
      const { id, subject, text } = (await queryOf(file))!;
      expect(await act(db, people.assistant, "send_email", file, { kind: "query", emailId: id, subject, text })).toMatchObject({ status: "ready_to_send" });
      expect(await queryOf(file)).toMatchObject({ status: "sent" });
    });

    it("aren't chased when the file is likely to be declined", async () => {
      const { file, people } = await newWorkspace(db);
      expect(await readyFile(db, file, factsWith({ "insured.operations": "Fireworks manufacturing" }))).toMatchObject({ group: "likely_decline" });
      expect(await queryOf(file)).toBeUndefined();
      expect(((await readFile(db, people.assistant, file.id)) as FullView).missing).toEqual(expect.arrayContaining([expect.objectContaining({ key: "premium.target" })]));
    });

    it("aren't asked for when nothing is missing", async () => {
      const { file, people } = await newWorkspace(db);
      await readyFile(db, file, complete);
      expect(await queryOf(file)).toBeUndefined();
      expect(await readFile(db, people.assistant, file.id)).toMatchObject({ missing: [] });
    });
  });

  it("counts the deadline from the day an email reached us, and runs the rules as of the day it was written", async () => {
    const { workspace } = await newWorkspace(db, []);
    const received = await receive({ workspaceId: workspace.id }, { ...sampleEmail("demo-01-lakefront"), at: new Date("2026-06-01T15:00:00Z") });
    if (received.result !== "new_submission") throw new Error("The sample didn't arrive.");
    const file = await readyFile(db, await reload(db, { workspaceId: workspace.id, id: received.submissionId }));
    expect(Date.now() - file.receivedAt.getTime()).toBeLessThan(60_000);
    expect(file.deadline).toBe(deadlineFor(file.receivedAt, null, workspace.timeZone));
    expect((await contextFor(db, file, await guideFor(db, file))).asOf).toBe("2026-06-01");
  });

  it("keeps the date the broker asked for, whenever the email reached us", async () => {
    const { file } = await newWorkspace(db);
    expect(await readyFile(db, file, factsWith({ "broker.answerBy": "2027-01-05" }))).toMatchObject({ deadline: "2027-01-05" });
  });

  it("S41 keeps the same business from two brokers as two files, and flags the second for a person", async () => {
    const { files, people } = await newWorkspace(db, ["demo-01-lakefront", "demo-02-delmar"]);
    const [first, second] = files as [Submission, Submission];
    expect(first.brokerFirm).not.toBe(second.brokerFirm);
    await readyFile(db, first);
    const flagged = await readyFile(db, second);
    expect(flagged.group).toBe("needs_judgment");
    const [rule] = await db.select().from(ruleResults).where(and(eq(ruleResults.submissionId, second.id), eq(ruleResults.ruleId, "K01")));
    expect(rule!.outcome).toBe("fail");
    // Nothing is closed or merged for them.
    const { files: listed } = await listFiles(db, people.assistant);
    expect(listed.map(({ reference }) => reference)).toEqual(expect.arrayContaining([first.reference, second.reference]));
    expect(await act(db, people.assistant, "send_to_underwriter", second, {})).toMatchObject({ status: "with_underwriter" });
  });

  it("S27 stops when something newer has started, and does nothing the second time", async () => {
    const { file, people } = await newWorkspace(db);
    const ready = await readyFile(db, file);
    const job = { workspaceId: file.workspaceId, submissionId: file.id };
    expect(await applyRules(db, { ...job, preparation: 1 })).toBe("out_of_date");
    const again = await act(db, people.assistant, "add_note", file, { kind: "phone", text: "They called." });
    expect(again).toMatchObject({ status: "preparing", preparation: 2 });
    expect(await applyRules(db, { ...job, preparation: 1 })).toBe("out_of_date");
    expect((await reload(db, file)).version).toBeGreaterThan(ready.version);
    expect(await applyRules(db, { ...job, preparation: 2 })).toBe("prepared");
  });

  it("S21 can be tried again or finished by hand after it fails", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, missingYear);
    await act(db, people.assistant, "add_note", file, { kind: "phone", text: "More to come." });
    const failed = async () => {
      const { workspaceId, id: submissionId, preparation } = await reload(db, file);
      await failPreparation(db, { workspaceId, submissionId, preparation }, "The service was down.");
      return reload(db, file);
    };
    expect(await failed()).toMatchObject({ status: "failed" });
    expect(await act(db, people.assistant, "retry", file, {})).toMatchObject({ status: "preparing", preparation: 3 });
    expect(await failed()).toMatchObject({ status: "failed" });
    expect(await act(db, people.assistant, "prepare_by_hand", file, {})).toMatchObject({ status: "needs_information", byHand: true });
    await act(db, people.assistant, "correct_fact", file, { facts: [{ key: "locations.2.yearBuilt", value: "1998" }], reason: "On the plans" });
    expect(await prepare(db, file)).toMatchObject({ status: "ready_to_send" });
  });
});

describe("the assistant's work", () => {
  it("corrects a fact with a reason, keeps the original and starts another round", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file);
    const corrected = await act(db, people.assistant, "correct_fact", file, {
      facts: [{ key: "locations.1.buildingValue", value: "$3,100,000" }, { key: "values.statedTotal", value: 8_100_000 }],
      reason: "The broker sent a newer valuation",
    });
    expect(corrected).toMatchObject({ status: "preparing", preparation: 2 });
    expect(await prepare(db, file)).toMatchObject({ status: "ready_to_send", totalValue: 8_100_000 });

    const rows = await db.select().from(facts).where(and(eq(facts.submissionId, file.id), eq(facts.key, "locations.1.buildingValue"))).orderBy(facts.preparation);
    expect(rows).toMatchObject([
      { preparation: 1, status: "verified", accepted: null },
      { preparation: 2, status: "corrected", accepted: { value: 3_100_000 }, values: [{ value: 3_000_000 }], correctedBy: people.assistant.id },
    ]);
    const event = (await auditTrail(db, file.workspaceId, file.id)).find((each) => each.event === "fact.corrected");
    expect(event!.details).toMatchObject({ facts: [{ before: 3_000_000, after: 3_100_000 }, {}], reason: "The broker sent a newer valuation" });
  });

  it.each([
    [{ key: "insured.password", value: "x" }, /isn't a fact/],
    [{ key: "locations.1.yearBuilt", value: "soon" }, /whole number/],
    [{ key: "cover.start", value: "next week" }, /date/],
  ])("refuses the correction %j", async (fact, message) => {
    const { file, people } = await newWorkspace(db);
    const ready = await readyFile(db, file);
    await expect(act(db, people.assistant, "correct_fact", file, { facts: [fact], reason: "A test" })).rejects.toThrow(message);
    expect((await reload(db, file)).version).toBe(ready.version);
  });

  it("S15 settles a disagreement using one of the values in the documents", async () => {
    const { file, people } = await newWorkspace(db);
    const settle = (value: number) => act(db, people.assistant, "settle_contradiction", file, { key: "locations.1.yearBuilt", value, reason: "Checked the deed" });
    expect(await readyFile(db, file, factsWith({ "locations.1.yearBuilt": [2010, 2012] }))).toMatchObject({ status: "needs_information" });
    await expect(settle(2011)).rejects.toThrow(/one of the values/);
    await settle(2012);
    expect(await prepare(db, file)).toMatchObject({ status: "ready_to_send" });
    const view = await readFile(db, people.assistant, file.id);
    expect(view).toMatchObject({ resolutions: [{ factKey: "locations.1.yearBuilt", value: 2012, by: people.assistant.name }] });
    await expect(settle(2012)).rejects.toThrow(/don't disagree/);
  });

  it("asks the broker, waits, and carries on when the reply comes back", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, missingYear);
    expect(await act(db, people.assistant, "send_email", file, { kind: "query", ...letter })).toMatchObject({ status: "waiting_for_broker" });
    const query = (await emailsOf(file)).at(-1)!;
    expect(query).toMatchObject({ status: "sent", toEmail: file.brokerEmail, subject: `Your submission [${file.reference}]`, sentBy: people.assistant.id });

    // S02, S03: another address and another subject, but the same thread.
    const reply = incoming({ inReplyTo: query.messageId, subject: "Year built" });
    expect(await receive(file, reply)).toEqual({ result: "reply", submissionId: file.id });
    expect(await reload(db, file)).toMatchObject({ status: "preparing", preparation: 2 });
    expect(await prepare(db, file)).toMatchObject({ status: "needs_information" });
  });

  it("shows how long a quiet broker has taken, and can remind them", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, missingYear);
    await act(db, people.assistant, "send_email", file, { kind: "query", ...letter });
    const longAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    await db.update(submissions).set({ statusSince: longAgo }).where(eq(submissions.id, file.id));
    const waiting = async () => (await listFiles(db, people.assistant)).files[0]!.waitingDays;
    // Two weeks hold ten working days, or fewer around holidays.
    const days = await waiting();
    expect(days).toBeGreaterThanOrEqual(7);
    expect(days).toBeLessThanOrEqual(10);
    expect(await act(db, people.assistant, "send_email", file, { kind: "reminder", ...letter })).toMatchObject({ status: "waiting_for_broker" });
    expect(await waiting()).toBe(days);
  });

  it("S43 keeps the draft when an email can't be sent, and sends the same one later", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, missingYear);
    const services = { ...defaultServices(db), mailer: { deliver: async () => Promise.reject(new Error("Mail is down")) } };
    expect(await act(db, people.assistant, "send_email", file, { kind: "query", ...letter }, services)).toMatchObject({ status: "needs_information" });
    const failed = (await emailsOf(file)).at(-1)!;
    expect(failed).toMatchObject({ status: "failed", text: "Hello" });
    const again = { kind: "query" as const, emailId: failed.id, ...letter };
    expect(await act(db, people.assistant, "send_email", file, again)).toMatchObject({ status: "waiting_for_broker" });
    expect((await emailsOf(file)).filter(({ id }) => id === failed.id)).toMatchObject([{ status: "sent" }]);
    await expect(act(db, people.assistant, "send_email", file, again)).rejects.toThrow(/already been sent/);
  });

  it("S45, S46 closes a withdrawn file, and prepares it again when the broker comes back", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    expect(await act(db, people.assistant, "close", file, { reason: "The broker withdrew" })).toMatchObject({ status: "closed", closedReason: "The broker withdrew" });
    await replyTo(file);
    expect(await reload(db, file)).toMatchObject({ status: "preparing", closedReason: null });
  });
});

describe("email arriving", () => {
  it("S01 ignores a second copy", async () => {
    const { file } = await newWorkspace(db);
    const email = incoming({ from: { name: "Ana", email: file.brokerEmail }, subject: file.reference });
    expect(await receive(file, email)).toMatchObject({ result: "reply" });
    expect(await receive(file, email)).toEqual({ result: "repeat" });
  });

  it("S03 lets the assistant choose when another firm quotes our reference", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file);
    const email = incoming({ subject: `About ${file.reference}`, attachments: [{ name: "values.pdf", type: "application/pdf", content: Buffer.from("x") }] });
    const received = await receive(file, email);
    expect(received).toMatchObject({ result: "other" });
    expect(await reload(db, file)).toMatchObject({ status: "ready_to_send" });
    const [waiting] = await listOtherEmails(db, people.assistant);
    expect(waiting).toMatchObject({ subject: email.subject, attachments: ["values.pdf"] });

    await sortEmail(db, people.assistant, waiting!.id, { as: "attach", fileId: file.id }, randomUUID());
    expect(await reload(db, file)).toMatchObject({ status: "preparing" });
    expect(await listOtherEmails(db, people.assistant)).toHaveLength(0);
    await expect(sortEmail(db, people.assistant, waiting!.id, { as: "done" }, randomUUID())).rejects.toThrow(/already been sorted/);
  });

  it("S04 leaves an email with no attachments for the assistant, who can make it a submission", async () => {
    const { file, people, workspace } = await newWorkspace(db);
    await receive(file, incoming({ subject: "Lunch?" }));
    await receive(file, incoming({ subject: "New risk in Ohio" }));
    const [lunch, risk] = await listOtherEmails(db, people.assistant);
    expect(await sortEmail(db, people.assistant, lunch!.id, { as: "done" }, randomUUID())).toMatchObject({ result: "other" });
    expect(await sortEmail(db, people.assistant, risk!.id, { as: "submission" }, randomUUID())).toMatchObject({ result: "new_submission" });
    expect(await listOtherEmails(db, people.assistant)).toHaveLength(0);
    const { files } = await listFiles(db, people.assistant);
    expect(files.map(({ reference }) => reference)).toEqual(expect.arrayContaining([file.reference, `TCI-${workspace.nextReference}`]));
  });

  it("S06 makes a file from an email with no attachments, and asks for everything", async () => {
    const { file, people } = await newWorkspace(db);
    await receive(file, incoming({ subject: "New risk in Ohio", text: "Please quote for a bakery in Dayton." }));
    const [waiting] = await listOtherEmails(db, people.assistant);
    await sortEmail(db, people.assistant, waiting!.id, { as: "submission" }, randomUUID());
    const made = (await db.select().from(submissions).where(eq(submissions.workspaceId, file.workspaceId))).find(({ id }) => id !== file.id)!;
    expect(await prepare(db, made)).toMatchObject({ status: "needs_information" });
    const query = (await emailsOf(made)).find(({ kind }) => kind === "query")!;
    for (const missing of ["name", "date cover should start", "list of locations", "claims history"]) expect(query.text).toContain(missing);
  });

  it("S16 uses a corrected document and keeps the old one", async () => {
    const { file } = await newWorkspace(db);
    const [old] = await db.select().from(documents).where(eq(documents.submissionId, file.id)).orderBy(documents.name);
    await readyFile(db, file);
    await replyTo(file, { attachments: [{ name: old!.name, type: old!.type, content: Buffer.from("corrected") }] });
    const copies = await db.select().from(documents).where(and(eq(documents.submissionId, file.id), eq(documents.name, old!.name)));
    expect(copies).toHaveLength(2);
    const replacement = copies.find(({ id }) => id !== old!.id)!;
    expect(copies.find(({ id }) => id === old!.id)).toMatchObject({ replacedBy: replacement.id });
    expect(replacement.replacedBy).toBeNull();
  });

  it("brings a file back from the underwriter when more arrives", async () => {
    const { file, people } = await newWorkspace(db);
    const sent = await sentFile(db, people.assistant, file);
    await replyTo(file);
    await prepare(db, file);
    const again = await act(db, people.assistant, "send_to_underwriter", file, {});
    expect(again).toMatchObject({ status: "with_underwriter", underwriterId: sent.underwriterId });
  });
});

describe("deciding", () => {
  it("records a quote, tells the policy system, and waits for the reply to be sent", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    const decided = await act(db, people.underwriter, "quote", file, { reason: "A good risk", conditions: "Sprinklers tested yearly" });
    expect(decided).toMatchObject({ status: "decided", policyState: "recorded" });
    const [decision] = await db.select().from(decisions).where(eq(decisions.submissionId, file.id));
    expect(decision).toMatchObject({ kind: "quote", version: 1, decidedBy: people.underwriter.id, conditions: "Sprinklers tested yearly" });
    expect(await standInPolicySystem(db).find(file.workspaceId, decision!.id)).toMatchObject({ state: "awaiting_pricing", reference: file.reference });

    // S42
    expect(await readFile(db, people.underwriter, file.id)).toMatchObject({ replyNotSent: true });
    await expect(act(db, people.assistant, "send_email", file, { kind: "query", ...letter })).rejects.toThrow(/person who decided/);
    await act(db, people.underwriter, "send_decision_email", file, letter);
    expect(await readFile(db, people.underwriter, file.id)).toMatchObject({ replyNotSent: false });
  });

  it("S33 lets an underwriter quote above their limit or outside appetite, says so first, and a referral leads to a decision", async () => {
    const outside = await newWorkspace(db);
    await sentFile(db, outside.people.assistant, outside.file, factsWith({ "locations.1.state": "TX" }));
    expect(await readFile(db, outside.people.underwriter, outside.file.id)).toMatchObject({ quoteNotice: "This is outside the appetite guide. You can still quote it." });
    expect(await act(db, outside.people.underwriter, "quote", outside.file, { reason: "Worth it" })).toMatchObject({ status: "decided" });

    const large = await newWorkspace(db);
    await sentFile(db, large.people.assistant, large.file, above);
    expect(await readFile(db, large.people.underwriter, large.file.id)).toMatchObject({ quoteNotice: expect.stringMatching(/above your usual limit of \$25m\. You can still quote it\.$/) });
    expect(await act(db, large.people.underwriter, "quote", large.file, { reason: "I know this business" })).toMatchObject({ status: "decided" });

    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file, above);
    const referred = await act(db, people.underwriter, "refer", file, { reason: "Above my limit", email: letter });
    expect(referred).toMatchObject({ status: "with_senior", seniorId: people.senior_underwriter.id, referredBy: people.underwriter.id });
    expect((await emailsOf(file)).at(-1)).toMatchObject({ kind: "referred", status: "sent" });
    await expect(act(db, people.underwriter, "decline", file, { reason: "Mine" })).rejects.toMatchObject({ why: "status" });
    expect(await act(db, people.senior_underwriter, "quote", file, { reason: "Within appetite" })).toMatchObject({ status: "decided" });
  });

  it("S31 sends the file back with the underwriter's questions", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    expect(await act(db, people.underwriter, "ask_for_more", file, { questions: "What are the roof details?" })).toMatchObject({ status: "needs_information" });
    const view = await readFile(db, people.assistant, file.id);
    expect(view).toMatchObject({ notes: [{ text: "What are the roof details?", by: people.underwriter.name }] });
    if (view.level !== "full") throw new Error("The assistant sees the whole file.");
    expect(handoverOf(view, await readAudit(db, people.assistant, file.id))).toMatchObject({ kind: "asked", by: people.underwriter.name, text: "What are the roof details?" });

    // The question goes to the broker, and the answer comes back to the same underwriter.
    const draft = draftQuestion("What are the roof details?", { contact: view.brokerContact, insured: view.insuredName, signedBy: people.assistant.name });
    expect(draft.text).toContain("What are the roof details?");
    expect(await act(db, people.assistant, "send_email", file, { kind: "query", ...draft })).toMatchObject({ status: "waiting_for_broker" });
    await replyTo(file, { text: "The roof was replaced in 2024." });
    await prepare(db, file);
    expect(await act(db, people.assistant, "send_to_underwriter", file, {})).toMatchObject({ status: "with_underwriter", underwriterId: people.underwriter.id });
    const back = await readFile(db, people.underwriter, file.id);
    if (back.level !== "full") throw new Error("The underwriter sees the whole file.");
    expect(handoverOf(back, await readAudit(db, people.underwriter, file.id))).toMatchObject({
      kind: "returned",
      question: { text: "What are the roof details?" },
      messages: [{ text: "The roof was replaced in 2024." }],
    });
  });

  it("shows an underwriter why each file needs them, what the agents recommend and what was decided", async () => {
    const { file, people } = await newWorkspace(db);
    const { preparation } = await sentFile(db, people.assistant, file, above);
    const advice = { workspaceId: file.workspaceId, submissionId: file.id, finding: "Large", reasons: [], concerns: [], checker: { status: "agreed" as const, points: [] } };
    await db.insert(recommendations).values([
      { ...advice, preparation, revision: 1, recommendation: "quote" },
      { ...advice, preparation, revision: 2, recommendation: "refer" },
    ]);
    const row = async (person = people.underwriter) => (await listFiles(db, person)).files[0]!;
    expect(await row()).toMatchObject({ isNew: true, details: { standsOut: ["Total value for an underwriter"], recommends: "refer", decision: null, newMessage: false } });
    await recordViewing(db, people.underwriter, file.id);
    expect(await row()).toMatchObject({ isNew: false });

    await act(db, people.underwriter, "decline", file, { reason: "Too large" });
    expect(await row()).toMatchObject({ details: { decision: "decline", newMessage: false } });
    expect(await row(people.assistant)).toMatchObject({ isNew: true, details: { decision: "decline" } });
    await replyTo(file);
    expect(await row()).toMatchObject({ details: { newMessage: true } });
    await recordViewing(db, people.underwriter, file.id);
    expect(await row()).toMatchObject({ details: { newMessage: false } });
  });

  it("tells the assistant what each file needs first, and who wrote about it", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, factsWith({ "locations.2.yearBuilt": null }));
    const details = async (person = people.assistant) => (await listFiles(db, person)).files[0]!.details;
    expect(await details()).toMatchObject({ firstGap: expect.stringContaining("Year built is missing"), news: null });
    expect(JSON.stringify(await listFiles(db, people.operations_head))).not.toContain("Year built");

    const [draft] = (await emailsOf(file)).filter(({ status }) => status === "draft");
    await act(db, people.assistant, "send_email", file, { kind: "query", emailId: draft!.id, subject: draft!.subject, text: draft!.text });
    expect(await details()).toMatchObject({ firstGap: null, news: null });
    await replyTo(file);
    await prepare(db, await reload(db, file));
    expect(await details()).toMatchObject({ firstGap: expect.stringContaining("Year built is missing"), news: "replied" });
    await act(db, people.assistant, "correct_fact", file, { facts: [{ key: "locations.2.yearBuilt", value: 1994 }], reason: "In the reply" });
    await prepare(db, await reload(db, file));

    await act(db, people.assistant, "send_to_underwriter", file, {});
    await act(db, people.underwriter, "ask_for_more", file, { questions: "How old is the roof?" });
    expect(await details()).toMatchObject({ news: "asked" });
    await replyTo(file);
    await prepare(db, await reload(db, file));
    expect(await details()).toMatchObject({ news: "replied" });
  });

  it("S35 saves the first of two decisions and tells the second person what happened", async () => {
    const { file, people } = await newWorkspace(db);
    const { version } = await sentFile(db, people.assistant, file);
    const click = (person: typeof people.underwriter, action: "quote" | "decline") =>
      performAction(db, person, action, { fileId: file.id, version, requestId: randomUUID() }, { reason: "Mine" });
    const results = await Promise.allSettled([click(people.underwriter, "quote"), click(people.senior_underwriter, "decline")]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const lost = results.find((each) => each.status === "rejected")!;
    expect(lost.reason).toMatchObject({ code: "changed", message: expect.stringMatching(/changed since you opened it/) });
    expect(await db.select().from(decisions).where(eq(decisions.submissionId, file.id))).toHaveLength(1);
  });

  it("S36 counts a double click once", async () => {
    const { file, people } = await newWorkspace(db);
    const { version } = await sentFile(db, people.assistant, file);
    const request = { fileId: file.id, version, requestId: randomUUID() };
    const click = () => performAction(db, people.underwriter, "quote", request, { reason: "Good" });
    await Promise.all([click(), click()]);
    expect((await auditTrail(db, file.workspaceId, file.id)).filter(({ event }) => event === "decision.recorded")).toHaveLength(1);
    await expect(performAction(db, people.assistant, "add_note", request, { kind: "message", text: "x" })).rejects.toThrow(/already been used/);
  });

  it("S37, S38 lets the decider reopen until the reply is sent, and then only a senior", async () => {
    const { file, people } = await newWorkspace(db);
    const policy = standInPolicySystem(db);
    await sentFile(db, people.assistant, file);
    await act(db, people.underwriter, "quote", file, { reason: "First thought" });
    expect(await act(db, people.underwriter, "reopen", file, { reason: "I missed something" })).toMatchObject({ status: "with_underwriter", policyState: "on_hold" });
    await act(db, people.underwriter, "decline", file, { reason: "Second thought" });
    await act(db, people.underwriter, "send_decision_email", file, letter);
    await expect(act(db, people.underwriter, "reopen", file, { reason: "Again" })).rejects.toMatchObject({ why: "status" });
    expect(await act(db, people.senior_underwriter, "reopen", file, { reason: "The broker complained" })).toMatchObject({
      status: "with_senior",
      seniorId: people.senior_underwriter.id,
    });
    expect(await readFile(db, people.underwriter, file.id)).toMatchObject({ level: "full" });
    await act(db, people.senior_underwriter, "quote", file, { reason: "Third thought" });

    const all = await db.select().from(decisions).where(eq(decisions.submissionId, file.id)).orderBy(decisions.version);
    expect(all.map(({ kind, replacedAt }) => [kind, replacedAt === null])).toEqual([["quote", false], ["decline", false], ["quote", true]]);
    expect(await policy.find(file.workspaceId, all[0]!.id)).toMatchObject({ state: "on_hold" });
    expect(await policy.find(file.workspaceId, all[2]!.id)).toMatchObject({ state: "awaiting_pricing" });
    const examples = await db.select().from(pastCases).where(eq(pastCases.workspaceId, file.workspaceId));
    expect(examples.filter(({ decisionId, withdrawnAt }) => decisionId && !withdrawnAt)).toMatchObject([{ decision: "quote", reason: "Third thought" }]);
  });

  it("keeps a claimant's name out of the past cases the agents read", async () => {
    const { file, people } = await newWorkspace(db);
    const claimant = "Rosalind Achterberg";
    await sentFile(db, people.assistant, file, factsWith({ "history.claims.1.claimant": claimant }));
    await act(db, people.underwriter, "quote", file, { reason: `${claimant} has recovered`, conditions: `Settle with ${claimant}` });
    const [kept] = await db.select().from(pastCases).where(and(eq(pastCases.workspaceId, file.workspaceId), isNotNull(pastCases.decisionId)));
    expect(kept).toMatchObject({ reason: "Claimant 1 has recovered", conditions: "Settle with Claimant 1" });
  });

  it("S39 shows a new message after a decision, and changes nothing by itself", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    await act(db, people.underwriter, "decline", file, { reason: "Too old" });
    expect(await replyTo(file)).toMatchObject({ result: "message" });
    expect(await reload(db, file)).toMatchObject({ status: "decided", preparation: 1 });
    expect(await act(db, people.underwriter, "reopen", file, { reason: "New information" })).toMatchObject({ status: "with_underwriter" });
  });

  it("asks for every high concern to be acknowledged before a decision", async () => {
    const { file, people } = await newWorkspace(db);
    const { preparation } = await sentFile(db, people.assistant, file);
    const concern = (id: string, severity: "high" | "low") => ({ id, severity, text: "A concern", sources: [] });
    const [advice] = await db
      .insert(recommendations)
      .values({
        workspaceId: file.workspaceId,
        submissionId: file.id,
        preparation,
        revision: 1,
        finding: "Mixed",
        recommendation: "decline",
        reasons: [],
        concerns: [concern("roof", "high"), concern("sign", "low")],
        checker: { status: "agreed", points: [] },
      })
      .returning();
    await expect(act(db, people.underwriter, "quote", file, { reason: "Fine" })).rejects.toThrow(/Acknowledge every high concern/);
    await expect(act(db, people.underwriter, "acknowledge_concern", file, { recommendationId: advice!.id, concernId: "nothing" })).rejects.toThrow(/have changed/);
    await act(db, people.underwriter, "acknowledge_concern", file, { recommendationId: advice!.id, concernId: "roof" });
    // S32
    await act(db, people.underwriter, "quote", file, { reason: "The roof is being replaced" });
    expect(await db.select().from(decisions).where(eq(decisions.submissionId, file.id))).toMatchObject([{ differsFromAgent: true }]);
  });

  it("asks for a high concern to be acknowledged again after new documents arrive", async () => {
    const { file, people } = await newWorkspace(db);
    const sent = await sentFile(db, people.assistant, file);
    const advise = async (preparation: number) => {
      const concerns = [{ id: "roof", severity: "high" as const, text: "A concern", sources: [] }];
      const values = { workspaceId: file.workspaceId, submissionId: file.id, preparation, revision: 1, finding: "Mixed", recommendation: "quote" as const, reasons: [], concerns, checker: { status: "agreed" as const, points: [] } };
      const [advice] = await db.insert(recommendations).values(values).returning();
      return { recommendationId: advice!.id, concernId: "roof" };
    };
    await act(db, people.underwriter, "acknowledge_concern", file, await advise(sent.preparation));
    await replyTo(file, { attachments: [{ name: "survey.txt", type: "txt", content: Buffer.from("A new survey") }] });
    const again = await prepare(db, file);
    await act(db, people.assistant, "send_to_underwriter", file, {});
    await advise(again.preparation);
    await expect(act(db, people.underwriter, "quote", file, { reason: "Fine" })).rejects.toThrow(/Acknowledge every high concern/);
  });

  it("S56 keeps the decision when the policy system is down, and tells it later", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    const down = async () => Promise.reject(new Error("The policy system is down"));
    const policy: PolicySystem = { requestPricing: down, hold: down, find: down };
    const decided = await act(db, people.underwriter, "quote", file, { reason: "Good" }, { ...defaultServices(db), policy });
    expect(decided).toMatchObject({ status: "decided", policyState: "pending" });
    expect(await retryPolicy(db, policy)).toBeGreaterThan(0);
    await retryPolicy(db, standInPolicySystem(db));
    expect(await reload(db, file)).toMatchObject({ policyState: "recorded" });
  });
});

describe("compliance", () => {
  it("S40 holds a possible match, sends no emails, and carries on once it's cleared", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, factsWith({ "insured.name": "Vostrane Trading" }));
    await expect(act(db, people.assistant, "send_email", file, { kind: "query", ...letter })).rejects.toMatchObject({ why: "status" });
    expect(await readFile(db, people.assistant, file.id)).toMatchObject({ level: "status", actions: ["add_note"] });
    expect(await readFile(db, people.compliance_lead, file.id)).toMatchObject({ heldFor: ["Vostrane Trading"] });
    expect(await replyTo(file)).toMatchObject({ result: "message" });
    expect(await reload(db, file)).toMatchObject({ status: "compliance_hold" });

    const cleared = await act(db, people.compliance_lead, "clear_match", file, { reason: "A different company" });
    expect(cleared).toMatchObject({ status: "preparing", clearedMatches: ["Vostrane Trading"] });
    expect(await prepare(db, file)).toMatchObject({ status: "ready_to_send" });
  });

  it("closes a confirmed match without saying why to everyone else", async () => {
    const { file, people } = await newWorkspace(db);
    await readyFile(db, file, factsWith({ "insured.name": "Vostrane Trading" }));
    expect(await act(db, people.compliance_lead, "confirm_match", file, { reason: "The same company" })).toMatchObject({ status: "closed" });
    const view = await readFile(db, people.assistant, file.id);
    expect(view).toMatchObject({ level: "status", status: "closed" });
    expect(JSON.stringify([view, await listFiles(db, people.assistant)])).not.toMatch(/The same company|compliance|K03/i);
    await expect(readAudit(db, people.assistant, file.id)).rejects.toMatchObject({ code: "conflict" });
    await expect(act(db, people.assistant, "send_email", file, { kind: "query", ...letter })).rejects.toMatchObject({ why: "status" });
    expect(await readFile(db, people.compliance_lead, file.id)).toMatchObject({ level: "full" });
  });

  it("shows claimant names only on request, and records that", async () => {
    const { file, people } = await newWorkspace(db);
    const name = "Priya Example";
    await readyFile(db, file, factsWith({ "history.claims.1.claimant": name }));
    expect(JSON.stringify(await readFile(db, people.assistant, file.id))).not.toContain(name);
    const { version } = await reload(db, file);
    const shown = await performAction(db, people.assistant, "reveal_names", { fileId: file.id, version, requestId: randomUUID() }, {});
    expect(shown).toEqual({ names: [{ key: "history.claims.1.claimant", name }] });
    await expect(act(db, people.compliance_lead, "reveal_names", file, {})).rejects.toMatchObject({ why: "role" });
    await act(db, people.assistant, "close", file, { reason: `${name} withdrew` });
    const audit = await readAudit(db, people.compliance_lead, file.id, "export_audit");
    expect(audit.map(({ event }) => event)).toEqual(expect.arrayContaining(["claimant_names.shown", "audit.exported"]));
    expect(JSON.stringify(audit)).not.toContain(name);
  });
});

describe("time spent deciding", () => {
  it("adds up active time and leaves out breaks", async () => {
    const { file, people } = await newWorkspace(db);
    await sentFile(db, people.assistant, file);
    const start = Date.now();
    for (const seconds of [0, 30, 60, 60 + 3_600, 90 + 3_600]) {
      await recordViewing(db, people.underwriter, file.id, new Date(start + seconds * 1_000));
    }
    await recordViewing(db, people.assistant, file.id);
    await act(db, people.underwriter, "decline", file, { reason: "Too old" });
    const timings = await db.select().from(decisionTimings).where(eq(decisionTimings.submissionId, file.id));
    expect(timings).toMatchObject([{ personId: people.underwriter.id, decisionId: expect.any(String) }]);
    expect(timings[0]!.activeMs).toBeGreaterThanOrEqual(90_000);
    expect(timings[0]!.activeMs).toBeLessThanOrEqual(90_000 + 120_000);
  });
});
