import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentProblem, type Ask } from "@/agents/llm";
import type { Status } from "@/domain/statuses";
import type { Database } from "@/server/database/client";
import { agentRuns, brokers, documents, emails, facts, resolutions, submissions } from "@/server/database/schema";
import type { Submission } from "@/server/files/change";
import { receiveEmail } from "@/server/files/inbox";
import { LIVE_RUNS_A_DAY, UPLOADS_A_DAY } from "@/server/files/limits";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { simulateReply } from "@/server/files/sample-reply";
import { listOtherEmails } from "@/server/files/sorting";
import { uploadEmail, type UploadInput } from "@/server/files/upload";
import { failPreparation } from "@/server/files/preparation";
import { difficultFiles } from "../../scripts/data/render/difficult";
import { factsWith } from "../support/facts";
import { noReader, readerWith, scripted, standInReader } from "../support/reader";
import { act, newWorkspace, openTestDatabase, reload } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

const jobFor = ({ workspaceId, id, preparation }: Submission) => ({ workspaceId, submissionId: id, preparation });

/** What the worker does with the file's newest round, including when it can't be read. */
async function read(file: Submission, reader: ReaderService = standInReader()): Promise<Submission> {
  const job = jobFor(await reload(db, file));
  try {
    await prepareFile(db, job, reader);
  } catch (error) {
    if (!(error instanceof AgentProblem)) throw error;
    await failPreparation(db, job, error.message);
  }
  return reload(db, file);
}
const runsOf = ({ id }: Submission) => db.select().from(agentRuns).where(eq(agentRuns.submissionId, id)).orderBy(agentRuns.startedAt);
const factOf = async ({ id, preparation }: Submission, key: string) =>
  (await db.select().from(facts).where(and(eq(facts.submissionId, id), eq(facts.preparation, preparation), eq(facts.key, key))))[0];
const queryOf = async ({ id }: Submission) =>
  (await db.select().from(emails).where(and(eq(emails.submissionId, id), eq(emails.kind, "query"), eq(emails.status, "draft"))))[0];

const base64 = (content: string | Uint8Array) => Buffer.from(content).toString("base64");
const upload = (changes: Partial<UploadInput> = {}): UploadInput => ({
  fromName: "Ana Ruiz",
  fromEmail: "ana.ruiz@newfirm.example.com",
  subject: "A new submission",
  text: "Please see attached.",
  files: [{ name: "notes.txt", content: base64("Named insured: Fernhill Paper LLC") }],
  ...changes,
});
const fernhill = { readings: [{ key: "insured.name", printed: "Fernhill Paper LLC", value: "Fernhill Paper LLC", source: "D1-P1-L1", through: null, unit: "one" as const, unitSource: null }] };

async function ask(file: Submission, assistant: Parameters<typeof act>[1]) {
  const draft = (await queryOf(file))!;
  return act(db, assistant, "send_email", file, { kind: "query", emailId: draft.id, subject: draft.subject, text: draft.text });
}

describe("the broker's answer", () => {
  it.each<[Parameters<typeof newWorkspace>[1] & string[], string, string | number, Status]>([
    [["demo-02-delmar"], "locations.2.yearBuilt", 1994, "ready_to_send"],
    // X01
    [["demo-03-two-warehouses"], "values.statedTotal", 9_650_000, "ready_to_send"],
    // X02
    [["demo-04-orrin"], "application.claims.total", 310_000, "ready_to_send"],
  ])("S02 to our question about %s settles %s and the file moves on", async (samples, key, value, status) => {
    const { file, people } = await newWorkspace(db, samples);
    const first = await read(file);
    expect(first.status).toBe("needs_information");
    expect((await ask(file, people.assistant)).status).toBe("waiting_for_broker");

    const requestId = randomUUID();
    const received = await simulateReply(db, people.assistant, file.id, requestId);
    expect(received).toMatchObject({ result: "reply", submissionId: file.id });
    expect(await simulateReply(db, people.assistant, file.id, requestId)).toEqual({ result: "repeat" });

    const second = await read(file);
    expect(second).toMatchObject({ status, preparation: 2 });
    const fact = (await factOf(second, key))!;
    expect(fact.accepted?.value ?? fact.values[0]!.value).toBe(value);
    expect((fact.accepted ?? fact.values[0]!).sources[0]).toMatch(/^E2-L\d+$/);
    expect(await queryOf(second)).toBeUndefined();
    await expect(simulateReply(db, people.assistant, file.id, randomUUID())).rejects.toThrow(/no reply to send/);
  });

  it("is written down once, as the broker's own", async () => {
    const { file, people } = await newWorkspace(db, ["demo-03-two-warehouses"]);
    await read(file);
    await ask(file, people.assistant);
    await simulateReply(db, people.assistant, file.id, randomUUID());
    await read(file);
    await act(db, people.assistant, "add_note", file, { kind: "phone", text: "They called to say thanks." });
    await read(file);
    expect(await db.select().from(resolutions).where(eq(resolutions.submissionId, file.id))).toMatchObject([
      { factKey: "values.statedTotal", value: 9_650_000, settledBy: null, reason: "The broker's answer by email." },
    ]);
  });

  it("S14, S19 leaves the next question asking only for what's still missing", async () => {
    const { workspace, people } = await newWorkspace(db);
    const received = await uploadEmail(db, people.assistant, upload(), randomUUID());
    const file = await reload(db, { workspaceId: workspace.id, id: (received as { submissionId: string }).submissionId });
    await read(file, readerWith(scripted(fernhill).ask));
    const before = (await queryOf(file))!.text;
    expect(before).toMatch(/sales/i);
    await act(db, people.assistant, "add_note", file, { kind: "phone", text: "Annual sales are $9,000,000." });
    const sales = { key: "insured.annualSales", printed: "$9,000,000", value: "9000000", source: "N1-L1", through: null, unit: "one" as const, unitSource: null };
    const after = await read(file, readerWith(scripted({ readings: [...fernhill.readings, sales] }).ask));
    expect((await factOf(after, "insured.annualSales"))!.values).toEqual([{ value: 9_000_000, sources: ["N1-L1"] }]);
    expect((await queryOf(file))!.text).not.toMatch(/sales/i);
  });
});

describe("the Reader's runs", () => {
  it("S23 never saves an invented fact, and shows what was left out", async () => {
    const { workspace, people } = await newWorkspace(db);
    const { submissionId } = (await uploadEmail(db, people.assistant, upload(), randomUUID())) as { submissionId: string };
    const file = { workspaceId: workspace.id, id: submissionId } as Submission;
    const invented = { key: "insured.annualSales", printed: "$9,000,000", value: "9000000", source: "D1-P1-L1", through: null, unit: "one" as const, unitSource: null };
    const done = await read(file, readerWith(scripted({ readings: [...fernhill.readings, invented] }, { readings: [invented] }).ask));
    expect(await factOf(done, "insured.annualSales")).toBeUndefined();
    expect((await runsOf(file))[0]!.result!.rejected).toMatchObject([{ key: "insured.annualSales" }]);
    expect(done.status).toBe("needs_information");
  });

  it("replays a recorded reading for free, and doesn't read the same thing twice", async () => {
    const { file, people } = await newWorkspace(db, ["demo-02-delmar"]);
    await read(file, { ...standInReader(), ask: noReader().ask });
    expect(await runsOf(file)).toMatchObject([{ status: "finished", costMicros: 0, recordedAt: expect.any(Date) }]);
    await act(db, people.assistant, "correct_fact", file, { facts: [{ key: "locations.2.yearBuilt", value: 1994 }], reason: "From the county record" });
    const again = await read(file, noReader());
    expect(again).toMatchObject({ status: "ready_to_send", preparation: 2 });
    expect(await runsOf(file)).toHaveLength(1);
  });

  it("S27 stop as soon as something newer arrives, and keep nothing", async () => {
    const { file, people } = await newWorkspace(db);
    let begun = () => {};
    const started = new Promise<void>((resolve) => (begun = resolve));
    const slow: Ask = ({ signal }) =>
      new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("stopped")));
        begun();
      });
    const running = prepareFile(db, jobFor(await reload(db, file)), readerWith(slow));
    await started;
    await act(db, people.assistant, "add_note", file, { kind: "phone", text: "One more thing." });
    expect(await running).toBe("out_of_date");
    expect(await runsOf(file)).toMatchObject([{ status: "stopped", problem: "Something newer arrived." }]);
    expect(await db.$count(facts, eq(facts.submissionId, file.id))).toBe(0);
  });

  it("S22 a cut-off answer is a failure, never an answer, and its cost still counts", async () => {
    const { file } = await newWorkspace(db);
    const cutOff = new AgentProblem("The AI's answer was cut off.", { inputTokens: 1_000_000, outputTokens: 100_000 });
    const failed = await read(file, readerWith(scripted(cutOff).ask));
    expect(failed).toMatchObject({ status: "failed" });
    expect(await runsOf(file)).toMatchObject([{ status: "failed", costMicros: 3_000_000, problem: "The AI's answer was cut off." }]);
    expect(await db.$count(facts, eq(facts.submissionId, file.id))).toBe(0);
  });

  it("S26 stop at the day's spending limit and at the workspace's limit", async () => {
    const { file, people } = await newWorkspace(db);
    const model = scripted({});
    expect((await read(file, readerWith(model.ask, { dailyLimitUsd: 0 }))).status).toBe("failed");
    const [run] = await db
      .insert(agentRuns)
      .values({ ...jobFor(file), agent: "reader", model: "claude-sonnet-5-6", effort: "low", promptVersion: "test", status: "failed" })
      .returning();
    await db.insert(agentRuns).values(Array.from({ length: LIVE_RUNS_A_DAY - 1 }, () => ({ ...run!, id: undefined })));
    await act(db, people.assistant, "retry", file, {});
    expect((await read(file, readerWith(model.ask))).status).toBe("failed");
    expect(model.requests).toEqual([]);
  });
});

it("S29 with the agents off, a file still goes from email to decision by hand", async () => {
  const { file, people } = await newWorkspace(db, ["demo-02-delmar"]);
  expect((await read(file, noReader())).status).toBe("failed");
  await act(db, people.assistant, "prepare_by_hand", file, {});
  const empty = await read(file, noReader());
  expect(empty).toMatchObject({ status: "needs_information", byHand: true });

  await act(db, people.assistant, "correct_fact", file, {
    facts: factsWith().map(({ key, values }) => ({ key, value: values[0]!.value })),
    reason: "Copied from the documents",
  });
  expect((await read(file, noReader())).status).toBe("ready_to_send");
  await act(db, people.assistant, "send_to_underwriter", file, {});
  const decided = await act(db, people.underwriter, "quote", file, { reason: "A clean risk" });
  expect(decided.status).toBe("decided");
  expect(await runsOf(file)).toEqual([]);
});

describe("uploading an email", () => {
  it("S11, S12 names each file that can't be read, and drafts a request for a new copy", async () => {
    const { workspace, people } = await newWorkspace(db);
    const difficult = await difficultFiles();
    const files = ["password.pdf", "corrupt.pdf", "scan.pdf"].map((name) => ({ name, content: base64(difficult.get(name)!) }));
    files.push({ name: "values.pdf", content: base64(difficult.get("merged-cells.xlsx")!) });
    const { submissionId } = (await uploadEmail(db, people.assistant, upload({ files }), randomUUID())) as { submissionId: string };
    const file = await read({ workspaceId: workspace.id, id: submissionId } as Submission, readerWith(scripted({}).ask));
    expect(file.status).toBe("needs_information");
    const { text } = (await queryOf(file))!;
    for (const { name } of files) expect(text).toContain(name);
  });

  it("counts a double click once, and only so many a day", async () => {
    const { workspace, people } = await newWorkspace(db, []);
    const requestId = randomUUID();
    await uploadEmail(db, people.assistant, upload(), requestId);
    expect(await uploadEmail(db, people.assistant, upload(), requestId)).toEqual({ result: "repeat" });
    expect(await db.$count(submissions, eq(submissions.workspaceId, workspace.id))).toBe(1);
    for (let count = 1; count < UPLOADS_A_DAY; count += 1) await uploadEmail(db, people.assistant, upload(), randomUUID());
    await expect(uploadEmail(db, people.assistant, upload(), randomUUID())).rejects.toThrow(/uploads a day/);
  });

  it("refuses an empty submission and files it can't take", async () => {
    const { people } = await newWorkspace(db);
    const refused = (changes: Partial<UploadInput>) => expect(uploadEmail(db, people.assistant, upload(changes), randomUUID())).rejects;
    await refused({ files: [] }).toThrow(/at least one file/);
    await refused({ files: [{ name: "letter.docx", content: base64("x") }] }).toThrow("letter.docx can't be read");
    await refused({ files: [{ name: "a.txt", content: base64("x") }, { name: "A.txt", content: base64("y") }] }).toThrow(/same name/);
  });

  it("S08 asks who an unknown sender is before anything is sent to them", async () => {
    const { workspace, people } = await newWorkspace(db);
    const { submissionId } = (await uploadEmail(db, people.assistant, upload(), randomUUID())) as { submissionId: string };
    const file = await read({ workspaceId: workspace.id, id: submissionId } as Submission, readerWith(scripted(fernhill).ask));
    expect(await db.$count(brokers, and(eq(brokers.workspaceId, workspace.id), eq(brokers.firm, file.brokerFirm)))).toBe(0);
    await expect(ask(file, people.assistant)).rejects.toThrow(/isn't on our broker list/);
    const draft = (await queryOf(file))!;
    const sent = await act(db, people.assistant, "send_email", file, { kind: "query", emailId: draft.id, subject: draft.subject, text: draft.text, confirmSender: true });
    expect(sent.status).toBe("waiting_for_broker");
  });

  it("S10 a general question by email waits in Other emails, and no agent reads it", async () => {
    const { workspace, people } = await newWorkspace(db, []);
    const question = {
      messageId: `<${randomUUID()}@example.com>`, inReplyTo: null, from: { name: "Ana", email: "ana@newfirm.example.com" }, to: "submissions@tarnfield.example.com",
      subject: "Our renewal", text: "Can you change the address on our policy?", at: new Date(), attachments: [],
    };
    expect(await db.transaction((tx) => receiveEmail(tx, workspace.id, question))).toMatchObject({ result: "other" });
    expect(await listOtherEmails(db, people.assistant)).toHaveLength(1);
    expect(await db.$count(submissions, eq(submissions.workspaceId, workspace.id))).toBe(0);
    expect(await db.$count(agentRuns, eq(agentRuns.workspaceId, workspace.id))).toBe(0);
  });
});

it("S05 splits one email about two businesses into two files, and reads both again", async () => {
  const { workspace, people } = await newWorkspace(db);
  const files = [{ name: "fernhill.txt", content: base64("Named insured: Fernhill Paper LLC") }, { name: "oakley.txt", content: base64("Named insured: Oakley Foods LLC") }];
  const { submissionId } = (await uploadEmail(db, people.assistant, upload({ files }), randomUUID())) as { submissionId: string };
  const two = { businesses: ["Fernhill Paper LLC", "Oakley Foods LLC"] };
  const file = await read({ workspaceId: workspace.id, id: submissionId } as Submission, readerWith(scripted(two).ask));
  expect((await runsOf(file))[0]!.result!.businesses).toEqual(two.businesses);

  const all = await db.select().from(documents).where(eq(documents.submissionId, file.id));
  const everything = all.map(({ id }) => id);
  await expect(act(db, people.assistant, "split_file", file, { documentIds: everything })).rejects.toThrow(/at least one document/);
  const split = await act(db, people.assistant, "split_file", file, { documentIds: [all.find(({ name }) => name === "oakley.txt")!.id] });
  expect(split.status).toBe("preparing");
  const names = async (id: string) => (await db.select().from(documents).where(and(eq(documents.submissionId, id), isNull(documents.replacedBy)))).map(({ name }) => name);
  expect(await names(file.id)).toEqual(["fernhill.txt"]);
  const [other] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, workspace.id), eq(submissions.brokerFirm, file.brokerFirm))).then((rows) => rows.filter(({ id }) => id !== file.id));
  expect(await names(other!.id)).toEqual(["oakley.txt"]);
  const model = scripted({});
  await read(other!, readerWith(model.ask));
  expect(model.requests[0]).toContain("Oakley");
  expect(model.requests[0]).not.toContain("Fernhill");
});
