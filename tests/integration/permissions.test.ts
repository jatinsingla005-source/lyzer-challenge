import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Person, type Role, ROLES } from "@/domain/people";
import type { Database } from "@/server/database/client";
import { agentRuns, agentSteps, documents, emails, recommendations, users } from "@/server/database/schema";
import type { Submission } from "@/server/files/change";
import { failPreparation } from "@/server/files/preparation";
import { receiveEmail } from "@/server/files/inbox";
import { requestAccessChange } from "@/server/people/manage";
import { draftRules } from "@/server/rules/versions";
import { loadRoute, type Reply, ROUTE_FILES, send, signIn, useApi } from "../support/api";
import { factsWith } from "../support/facts";
import { act, asPerson, newWorkspace, openTestDatabase, readyFile, reload, sentFile } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  useApi();
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());

const requestId = () => randomUUID();
/** A demo file whose broker has a reply ready. */
const ANSWERED = ["demo-02-delmar"] as const;
const letter = { subject: "Your submission", text: "Hello" };
const reason = "Because";
const CLAIMANT = "Harriet Oakes";
const withClaim = factsWith({ "history.claims.1.claimant": CLAIMANT });

type World = Awaited<ReturnType<typeof newWorkspace>>;
type Call = { method: "GET" | "POST"; path: string; body?: unknown };
type SetUp = (world: World) => Promise<Call>;

const call = async (person: Person, { method, path, body }: Call): Promise<Reply> => send(method, path, { cookie: await signIn(db, person), body });
const everyone = async (world: World, request: Call) => {
  const replies = {} as Record<Role, Reply>;
  for (const role of ROLES) replies[role] = await call(world.people[role], request);
  return replies;
};

/** A click on a file, at its newest version. */
async function click(file: Submission, action: string, input: unknown = {}): Promise<Call> {
  const { version } = await reload(db, file);
  return { method: "POST", path: `submissions/${file.id}/${action}`, body: { version, requestId: requestId(), input } };
}
const get = (path: string): Call => ({ method: "GET", path });

const ready = ({ file }: World, facts = withClaim) => readyFile(db, file, facts);
const sent = ({ file, people }: World, facts = withClaim) => sentFile(db, people.assistant, file, facts);
async function decided(world: World) {
  await sent(world);
  return act(db, world.people.underwriter, "decline", world.file, { reason });
}
async function referred(world: World) {
  await sent(world);
  return act(db, world.people.underwriter, "refer", world.file, { reason });
}
const held = (world: World) => ready(world, factsWith({ "insured.name": "Vostrane Trading", "history.claims.1.claimant": CLAIMANT }));

/** An email that matches no file. */
async function unsorted({ workspace }: World): Promise<string> {
  const at = new Date();
  const messageId = `<${requestId()}@example.com>`;
  await db.transaction((tx) =>
    receiveEmail(tx, workspace.id, {
      messageId,
      inReplyTo: null,
      from: { name: "A broker", email: "someone@unknown.example.com" },
      to: "submissions@tarnfield.example.com",
      subject: "Lunch?",
      text: "Are you free on Friday?",
      at,
      attachments: [],
    }),
  );
  const [email] = await db.select().from(emails).where(eq(emails.messageId, messageId));
  return email!.id;
}
/** A file whose question has gone to the sample broker, who has an answer ready. */
async function asked(world: World) {
  await ready(world, factsWith({ "locations.2.yearBuilt": null }));
  await act(db, world.people.assistant, "send_email", world.file, { kind: "query", ...letter });
  return { method: "POST", path: `submissions/${world.file.id}/simulate-reply`, body: { requestId: requestId() } } satisfies Call;
}
const uploading = (): Call => ({
  method: "POST",
  path: "submissions",
  body: {
    requestId: requestId(),
    input: { fromName: "A broker", fromEmail: "a@broker.example.com", ...letter, files: [{ name: "notes.txt", content: Buffer.from("Hello").toString("base64") }] },
  },
});
const documentsOf = ({ file }: World) => db.select().from(documents).where(eq(documents.submissionId, file.id));
const limitChange = { role: "underwriter", authorityLimit: 30_000_000, reason } as const;
const ruleChange = { changes: { R01: { limitDollars: 7_000_000 } }, reason };
const drafted = ({ people }: World) => draftRules(db, people.operations_head, ruleChange, requestId());

const ASSISTANT = "assistant";
const UNDERWRITER = "underwriter";
const SENIOR = "senior_underwriter";
const COMPLIANCE = "compliance_lead";
const OPS = "operations_head";
const CUO = "chief_underwriting_officer";

/**
 * "What each role can do", row by row from section 5 of the build plan. Everyone not listed must be refused.
 * `tooLateFor` is a role that could have done it earlier, so it gets a conflict instead.
 */
const CAN_DO: [row: string, roles: Role[], setUp: SetUp, tooLateFor?: Role][] = [
  ["correct a fact", [ASSISTANT], async (w) => click(await ready(w), "correct_fact", { facts: [{ key: "locations.2.yearBuilt", value: 1999 }], reason })],
  [
    "settle a contradiction",
    [ASSISTANT],
    async (w) => click(await ready(w, factsWith({ "locations.1.yearBuilt": [1998, 2004] })), "settle_contradiction", { key: "locations.1.yearBuilt", value: 1998, reason }),
  ],
  ["add a phone note", [ASSISTANT], async (w) => click(await ready(w), "add_note", { kind: "phone", text: "They called." })],
  ["prepare a file by hand", [ASSISTANT], async (w) => click(await failed(w), "prepare_by_hand")],
  ["try a failed file again", [ASSISTANT], async (w) => click(await failed(w), "retry")],
  ["send an email to a broker", [ASSISTANT], async (w) => click(await ready(w), "send_email", { kind: "query", ...letter })],
  ["send a decision email", [UNDERWRITER], async (w) => click(await decided(w), "send_decision_email", letter)],
  [
    "send a decision email after a referral",
    [SENIOR],
    async (w) => {
      await referred(w);
      return click(await act(db, w.people.senior_underwriter, "decline", w.file, { reason }), "send_decision_email", letter);
    },
  ],
  [
    "ask for a change to a report",
    [ASSISTANT],
    async (w) => {
      const file = await ready(w);
      await recommend(w);
      return click(file, "request_change", { feedback: "Say more about the roof." });
    },
  ],
  ["ask about a report before it's sent", [ASSISTANT], async (w) => click(await ready(w), "ask", { question: "What do they do?" })],
  ["ask about a report while it's being decided", [UNDERWRITER, SENIOR], async (w) => click(await sent(w), "ask", { question: "What do they do?" }), ASSISTANT],
  ["send a file to an underwriter", [ASSISTANT], async (w) => click(await ready(w), "send_to_underwriter")],
  ["quote", [UNDERWRITER, SENIOR], async (w) => click(await sent(w), "quote", { reason })],
  [
    "quote above the underwriter's usual limit",
    [UNDERWRITER, SENIOR],
    async (w) =>
      click(
        await sent(w, factsWith({ "locations.1.buildingValue": 14_000_000, "locations.2.buildingValue": 14_000_000, "values.statedTotal": 30_000_000 })),
        "quote",
        { reason },
      ),
  ],
  ["decline", [UNDERWRITER, SENIOR], async (w) => click(await sent(w), "decline", { reason })],
  ["reopen a decided file", [UNDERWRITER, SENIOR], async (w) => click(await decided(w), "reopen", { reason })],
  [
    "reopen after the reply was sent",
    [SENIOR],
    async (w) => {
      await decided(w);
      return click(await act(db, w.people.underwriter, "send_decision_email", w.file, letter), "reopen", { reason });
    },
    UNDERWRITER,
  ],
  ["clear a sanctions match", [COMPLIANCE], async (w) => click(await held(w), "clear_match", { reason })],
  ["confirm a sanctions match", [COMPLIANCE], async (w) => click(await held(w), "confirm_match", { reason })],
  ["refer", [UNDERWRITER], async (w) => click(await sent(w), "refer", { reason })],
  ["ask for more information", [UNDERWRITER, SENIOR], async (w) => click(await sent(w), "ask_for_more", { questions: "Which roof?" })],
  [
    "acknowledge a concern",
    [UNDERWRITER, SENIOR],
    async (w) => click(await sent(w), "acknowledge_concern", { recommendationId: await recommend(w), concernId: "roof" }),
  ],
  ["split a file", [ASSISTANT], async (w) => click(await ready(w), "split_file", { documentIds: [(await documentsOf(w))[0]!.id] })],
  ["upload a submission", [ASSISTANT], async () => uploading()],
  ["bring in the sample broker's reply", [ASSISTANT], asked],
  ["close a file", [ASSISTANT], async (w) => click(await ready(w), "close", { reason })],
  ["sort other emails", [ASSISTANT], async (w) => ({ method: "POST", path: `emails/${await unsorted(w)}/sort`, body: { requestId: requestId(), input: { as: "done" } } })],
  ["see other emails", [ASSISTANT], async () => get("emails")],
  ["reassign a file", [OPS], async (w) => click(await sent(w), "reassign", { role: UNDERWRITER, personId: (await colleague(w, UNDERWRITER)).id })],
  ["hand over someone's files", [OPS], async (w) => onPerson(w, "hand-over")],
  ["deactivate a person", [OPS], async (w) => onPerson(w, "deactivate")],
  [
    "bring a person back",
    [OPS],
    async (w) => {
      const { id } = await colleague(w, UNDERWRITER);
      await db.update(users).set({ active: false }).where(eq(users.id, id));
      return { method: "POST", path: `people/${id}/reactivate`, body: { requestId: requestId() } };
    },
  ],
  ["request a role or limit change", [OPS], async ({ people }) => ({ method: "POST", path: `people/${people.underwriter.id}/access`, body: { requestId: requestId(), input: limitChange } })],
  ...(["approve", "reject"] as const).map((step): (typeof CAN_DO)[number] => [
    `${step} a role or limit change`,
    [CUO],
    async ({ people }) => {
      const { id } = await requestAccessChange(db, people.operations_head, people.underwriter.id, limitChange, requestId());
      return { method: "POST", path: `access-changes/${id}/${step}`, body: { requestId: requestId() } };
    },
  ]),
  ["export an audit record", [COMPLIANCE], async (w) => ({ method: "POST", path: `submissions/${(await sent(w)).id}/audit/export`, body: {} })],
  ["draft a rule change", [OPS], async () => ({ method: "POST", path: "rules", body: { requestId: requestId(), input: ruleChange } })],
  ["approve a rule change", [CUO], async (w) => ({ method: "POST", path: `rules/${(await drafted(w)).id}/approve`, body: { requestId: requestId() } })],
  ["reject a rule change", [CUO], async (w) => ({ method: "POST", path: `rules/${(await drafted(w)).id}/reject`, body: { requestId: requestId() } })],
];

async function colleague({ workspace }: World, role: Role): Promise<Person> {
  const authorityLimit = role === UNDERWRITER ? 25_000_000 : null;
  const [user] = await db
    .insert(users)
    .values({ workspaceId: workspace.id, name: "Sam Lee", email: `${requestId()}@tarnfield.example.com`, role, authorityLimit })
    .returning();
  return asPerson(user!);
}
async function onPerson(world: World, action: string): Promise<Call> {
  await colleague(world, UNDERWRITER);
  return { method: "POST", path: `people/${world.people.underwriter.id}/${action}`, body: { requestId: requestId() } };
}
async function failed(world: World): Promise<Submission> {
  await ready(world);
  const file = await act(db, world.people.assistant, "add_note", world.file, { kind: "phone", text: "More to come." });
  await failPreparation(db, { workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation }, "The service was down.");
  return reload(db, file);
}
/** What the Analyst and Checker would leave behind. */
async function recommend({ file, workspace }: World): Promise<string> {
  const { preparation } = await reload(db, file);
  const at = { workspaceId: workspace.id, submissionId: file.id, preparation };
  const [saved] = await db
    .insert(recommendations)
    .values({
      ...at,
      revision: 1,
      finding: `The claim by ${CLAIMANT} is closed.`,
      recommendation: "quote",
      reasons: [],
      concerns: [{ id: "roof", severity: "high", text: "The roof is old.", sources: [] }],
      checker: { status: "disagreed", points: [{ text: "The roof was replaced.", agrees: false }] },
    })
    .returning();
  const [run] = await db.insert(agentRuns).values({ ...at, agent: "analyst", model: "m", effort: "low", promptVersion: "1", status: "finished" }).returning();
  await db.insert(agentSteps).values({ workspaceId: workspace.id, runId: run!.id, position: 1, title: "Looked up past decisions", tool: "find_past_decisions", details: { found: 3 } });
  return saved!.id;
}

describe("what each role can do", () => {
  it.each(CAN_DO)("%s", async (_, allowed, setUp, tooLateFor) => {
    const world = await newWorkspace(db, ANSWERED);
    const request = await setUp(world);
    const before = await reload(db, world.file);
    for (const role of ROLES.filter((each) => !allowed.includes(each))) {
      const { status, body } = await call(world.people[role], request);
      expect(role === tooLateFor ? [409] : [403, 404], `${role} got ${status}`).toContain(status);
      expect(body.error.message).toEqual(expect.any(String));
    }
    expect(await reload(db, world.file)).toEqual(before);

    for (const [index, role] of allowed.entries()) {
      const fresh = index === 0 ? world : await newWorkspace(db, ANSWERED);
      const { status, body } = await call(fresh.people[role], index === 0 ? request : await setUp(fresh));
      expect(status, `${role}: ${JSON.stringify(body)}`).toBe(200);
    }
  });

  it("publishes an approved rule change for Dana or Victoria, and nobody else", async () => {
    const world = await newWorkspace(db);
    const { id } = await drafted(world);
    const step = (name: string): Call => ({ method: "POST", path: `rules/${id}/${name}`, body: { requestId: requestId() } });
    expect((await call(world.people.operations_head, step("approve"))).status).toBe(403);
    expect((await call(world.people.chief_underwriting_officer, step("approve"))).status).toBe(200);
    for (const role of [ASSISTANT, UNDERWRITER, SENIOR, COMPLIANCE] as const) expect((await call(world.people[role], step("publish"))).status).toBe(403);
    expect((await call(world.people.operations_head, step("publish"))).status).toBe(200);
  });
});

/** "What each role can see", from the same section. */
describe("what each role can see", () => {
  type Level = "full" | "status" | "none" | "count";
  const STAGES: [stage: string, setUp: (world: World) => Promise<Submission>, levels: Record<Role, Level>][] = [
    ["not yet sent", ready, { assistant: "full", underwriter: "none", senior_underwriter: "none", compliance_lead: "full", operations_head: "status", chief_underwriting_officer: "count" }],
    ["sent", sent, { assistant: "full", underwriter: "full", senior_underwriter: "full", compliance_lead: "full", operations_head: "status", chief_underwriting_officer: "full" }],
    ["referred up", referred, { assistant: "status", underwriter: "full", senior_underwriter: "full", compliance_lead: "full", operations_head: "status", chief_underwriting_officer: "full" }],
    ["held by compliance", held, { assistant: "status", underwriter: "none", senior_underwriter: "none", compliance_lead: "full", operations_head: "status", chief_underwriting_officer: "count" }],
  ];

  it.each(STAGES)("a file that is %s", async (_, setUp, levels) => {
    const world = await newWorkspace(db);
    const { id, insuredName } = await setUp(world);
    await recommend(world);
    const files = await everyone(world, get(`submissions/${id}`));
    const queues = await everyone(world, get("submissions"));
    for (const role of ROLES) {
      const level = levels[role];
      const { status, body } = files[role];
      const queue = queues[role].body;
      const hidden = level === "none" || level === "count";
      expect(status, role).toBe(hidden ? 404 : 200);
      expect(queue.files, role).toHaveLength(hidden ? 0 : 1);
      expect(queue.notShown, role).toBe(level === "count" ? 1 : 0);
      if (hidden) {
        expect(JSON.stringify(body)).not.toContain(insuredName);
        continue;
      }
      expect(body.level, role).toBe(level);
      const text = JSON.stringify([body, queue]);
      // The agent's work and the business details come with the full view only.
      expect("facts" in body && "recommendation" in body && "activity" in body, role).toBe(level === "full");
      expect("details" in queue.files[0], role).toBe(level === "full");
      expect(text.includes(insuredName), role).toBe(role !== OPS);
      if (role === OPS) expect(text).not.toContain(world.file.insuredName);
      expect(text, role).not.toContain(CLAIMANT);
      if (level !== "full") continue;
      expect(body.recommendation).toMatchObject({ checker: { status: "disagreed" } });
      expect(body.recommendation.finding).toBe("The claim by Claimant 1 is closed.");
      // Everyone sees a summary of each step. Only compliance sees the tools behind it.
      expect(body.activity).toMatchObject([{ title: "Looked up past decisions" }]);
      expect("details" in body.activity[0], role).toBe(role === COMPLIANCE);
    }
  });

  it("another underwriter's referral stays hidden", async () => {
    const world = await newWorkspace(db);
    const { id } = await referred(world);
    const sam = await colleague(world, UNDERWRITER);
    expect((await call(sam, get(`submissions/${id}`))).status).toBe(404);
  });

  it("claimant names and original documents, only for the people assigned", async () => {
    const world = await newWorkspace(db);
    const file = await referred(world);
    const reopened = await act(db, world.people.senior_underwriter, "ask_for_more", file, { questions: "Which roof?" });
    const [document] = await db.select().from(documents).where(eq(documents.submissionId, file.id));
    const stranger = await colleague(world, ASSISTANT);
    const expected: [Person, number, number][] = [
      [world.people.assistant, 200, 200],
      [world.people.underwriter, 200, 200],
      [world.people.senior_underwriter, 200, 200],
      [stranger, 403, 403],
      [world.people.compliance_lead, 403, 403],
      [world.people.operations_head, 403, 403],
      [world.people.chief_underwriting_officer, 403, 403],
    ];
    for (const [person, names, original] of expected) {
      const reply = await call(person, await click(reopened, "reveal_names"));
      expect(reply.status, person.role).toBe(names);
      expect(JSON.stringify(reply.body).includes(CLAIMANT), person.role).toBe(names === 200);
      const opened = await call(person, get(`documents/${document!.id}`));
      expect(opened.status, person.role).toBe(original);
      if (original !== 200) continue;
      expect(Buffer.from(await opened.response.arrayBuffer()).equals(document!.content)).toBe(true);
      expect(opened.response.headers.get("content-disposition")).toMatch(/^attachment/);
    }
    const { body } = await call(world.people.compliance_lead, get(`submissions/${file.id}/audit`));
    const events = (body.events as { event: string }[]).map(({ event }) => event);
    expect(events.filter((event) => event === "document.opened")).toHaveLength(3);
  });

  it("the audit record, only for the people assigned, compliance and the CUO", async () => {
    const world = await newWorkspace(db);
    const { id } = await sent(world);
    const request = get(`submissions/${id}/audit`);
    const replies = await everyone(world, request);
    const statuses = Object.fromEntries(ROLES.map((role) => [role, replies[role].status]));
    expect(statuses).toEqual({ assistant: 200, underwriter: 200, senior_underwriter: 403, compliance_lead: 200, operations_head: 403, chief_underwriting_officer: 200 });
    expect((await call(await colleague(world, ASSISTANT), request)).status).toBe(403);
    expect((await call(await colleague(world, UNDERWRITER), request)).status).toBe(403);
    expect(replies.assistant.body.events.length).toBeGreaterThan(2);
  });

  it("results, people and the system check", async () => {
    const world = await newWorkspace(db);
    const statuses = async (request: Call) => {
      const replies = await everyone(world, request);
      return ROLES.filter((role) => replies[role].status !== 403);
    };
    expect(await statuses(get("results"))).toEqual([COMPLIANCE, OPS, CUO]);
    expect(await statuses(get("people"))).toEqual([OPS, CUO]);
    expect(await statuses({ method: "POST", path: "system-check", body: {} })).toEqual([COMPLIANCE, OPS, CUO]);
    expect(await statuses(get(`system-check/${requestId()}`))).toEqual([COMPLIANCE, OPS, CUO]);
  });

  it("the rules in use for everyone, and every version for the roles that manage them", async () => {
    const world = await newWorkspace(db);
    const { id } = await drafted(world);
    const lists = await everyone(world, get("rules"));
    const previews = await everyone(world, get(`rules/${id}/preview`));
    for (const role of ROLES) {
      const all = [COMPLIANCE, OPS, CUO].includes(role);
      expect(lists[role].body.guides, role).toHaveLength(all ? 2 : 1);
      expect(lists[role].body.guidance[0].content, role).toEqual(expect.anything());
      expect(previews[role].status, role).toBe(all ? 200 : 403);
    }
  });
});

describe("every API route", () => {
  /** A request that works for the right person, or null for the few routes that belong to nobody's workspace. */
  const ROUTES: Record<string, { as: Role; setUp: SetUp } | null> = {
    health: null,
    "auth/sign-in/demo": null,
    "auth/sign-out": null,
    "auth/demo/start-again": null,
    me: { as: ASSISTANT, setUp: async () => get("me") },
    results: { as: OPS, setUp: async () => get("results") },
    people: { as: OPS, setUp: async () => get("people") },
    emails: { as: ASSISTANT, setUp: async () => get("emails") },
    rules: { as: OPS, setUp: async () => get("rules") },
    submissions: { as: ASSISTANT, setUp: async () => get("submissions") },
    "system-check": { as: OPS, setUp: async () => ({ method: "POST", path: "system-check", body: {} }) },
    "system-check/[id]": { as: OPS, setUp: async () => get(`system-check/${requestId()}`) },
    "submissions/[id]": { as: ASSISTANT, setUp: async (w) => get(`submissions/${(await ready(w)).id}`) },
    "submissions/[id]/audit": { as: COMPLIANCE, setUp: async (w) => get(`submissions/${(await ready(w)).id}/audit`) },
    "submissions/[id]/audit/export": { as: COMPLIANCE, setUp: async (w) => ({ method: "POST", path: `submissions/${(await ready(w)).id}/audit/export`, body: {} }) },
    "submissions/[id]/viewing": { as: ASSISTANT, setUp: async (w) => ({ method: "POST", path: `submissions/${(await ready(w)).id}/viewing`, body: {} }) },
    "submissions/[id]/[action]": { as: ASSISTANT, setUp: async (w) => click(await ready(w), "close", { reason }) },
    "submissions/[id]/simulate-reply": { as: ASSISTANT, setUp: asked },
    "submissions/[id]/source/[source]": { as: ASSISTANT, setUp: async (w) => get(`submissions/${(await ready(w)).id}/source/E1`) },
    "documents/[id]": {
      as: ASSISTANT,
      setUp: async (w) => {
        await ready(w);
        const [document] = await documentsOf(w);
        return get(`documents/${document!.id}`);
      },
    },
    "emails/[id]/sort": { as: ASSISTANT, setUp: async (w) => ({ method: "POST", path: `emails/${await unsorted(w)}/sort`, body: { requestId: requestId(), input: { as: "done" } } }) },
    "rules/[id]/preview": { as: OPS, setUp: async (w) => get(`rules/${(await drafted(w)).id}/preview`) },
    "rules/[id]/[step]": { as: CUO, setUp: async (w) => ({ method: "POST", path: `rules/${(await drafted(w)).id}/approve`, body: { requestId: requestId() } }) },
    "people/[id]/deactivate": { as: OPS, setUp: (w) => onPerson(w, "deactivate") },
    "people/[id]/hand-over": { as: OPS, setUp: (w) => onPerson(w, "hand-over") },
    "people/[id]/reactivate": { as: OPS, setUp: async (w) => {
      const { id } = await colleague(w, UNDERWRITER);
      await db.update(users).set({ active: false }).where(eq(users.id, id));
      return { method: "POST", path: `people/${id}/reactivate`, body: { requestId: requestId() } };
    } },
    "people/[id]/access": { as: OPS, setUp: async ({ people }) => ({ method: "POST", path: `people/${people.underwriter.id}/access`, body: { requestId: requestId(), input: limitChange } }) },
    "access-changes/[id]/[decision]": {
      as: CUO,
      setUp: async ({ people }) => {
        const { id } = await requestAccessChange(db, people.operations_head, people.underwriter.id, limitChange, requestId());
        return { method: "POST", path: `access-changes/${id}/approve`, body: { requestId: requestId() } };
      },
    },
  };

  it("is listed here, so a new one can't be added without these checks", () => {
    expect(Object.keys(ROUTES).sort()).toEqual([...ROUTE_FILES].sort());
  });

  const checked = Object.entries(ROUTES).flatMap(([route, entry]) => (entry ? [{ route, ...entry }] : []));

  it.each(checked)("S52 $route shows and changes nothing for someone in another workspace", async ({ route, as, setUp }) => {
    const world = await newWorkspace(db, ANSWERED);
    const stranger = await newWorkspace(db);
    const request = await setUp(world);
    const reply = await call(stranger.people[as], request);
    if (route.includes("[id]")) expect(reply.status).toBe(404);
    const text = JSON.stringify(reply.body ?? {});
    for (const id of [world.workspace.id, world.file.id, ...Object.values(world.people).map((each) => each.id)]) expect(text).not.toContain(id);
    // The same request still works for the right person, so nothing was used up and the refusal wasn't luck.
    if (route !== "system-check/[id]" && route !== "system-check") expect((await call(world.people[as], request)).status).toBe(200);
  });

  it.each(checked)("$route needs someone who is signed in", async ({ route }) => {
    const handlers = await loadRoute(route);
    for (const method of ["GET", "POST"] as const) {
      if (!handlers[method]) continue;
      const path = route.replace("[id]", requestId()).replace(/\[\w+\]/, "close");
      expect((await send(method, path)).status).toBe(401);
    }
  });

  it.each(ROUTE_FILES.filter((route) => route !== "health"))("%s refuses a change sent from another site", async (route) => {
    if (!(await loadRoute(route)).POST) return;
    const { people } = await newWorkspace(db);
    const path = route.replace("[id]", requestId()).replace(/\[\w+\]/, "close");
    for (const origin of ["https://evil.example.com", "null", ""]) {
      expect((await send("POST", path, { cookie: await signIn(db, people.assistant), headers: { origin } })).status).toBe(403);
    }
  });
});

describe("requests", () => {
  it("S36 counts a double click once, wherever it is", async () => {
    const world = await newWorkspace(db);
    const cookie = await signIn(db, world.people.operations_head);
    const body = { requestId: requestId(), input: ruleChange };
    const both = await Promise.all([1, 2].map(() => send("POST", "rules", { cookie, body })));
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(both.filter((reply) => reply.body.repeated)).toHaveLength(1);
    expect((await send("GET", "rules", { cookie })).body.guides).toHaveLength(2);

    const other = { requestId: body.requestId };
    const draft = both.find((reply) => reply.body.id)!.body.id;
    expect((await call(world.people.chief_underwriting_officer, { method: "POST", path: `rules/${draft}/approve`, body: other })).status).toBe(409);
  });

  it("S35 tells someone their page is out of date", async () => {
    const world = await newWorkspace(db);
    const old = await click(await sent(world), "decline", { reason });
    await act(db, world.people.senior_underwriter, "quote", world.file, { reason });
    expect(await call(world.people.underwriter, old)).toMatchObject({ status: 409, body: { error: { code: "changed" } } });
  });

  it.each([
    ["words that aren't JSON", "{", 422],
    ["a missing version", { requestId: randomUUID(), input: { reason } }, 422],
    ["a field that doesn't belong", { requestId: randomUUID(), version: 1, input: { reason, decidedBy: "agent:analyst" } }, 422],
    ["a missing reason", { requestId: randomUUID(), version: 1, input: { reason: " " } }, 422],
    ["far too much text", { requestId: randomUUID(), version: 1, input: { reason: "x".repeat(1_100_000) } }, 422],
  ])("refuses %s", async (_, body, status) => {
    const world = await newWorkspace(db);
    const reply = await call(world.people.assistant, { method: "POST", path: `submissions/${world.file.id}/close`, body });
    expect(reply.status).toBe(status);
    expect(await reload(db, world.file)).toMatchObject({ status: "preparing" });
  });

  it("treats an unknown action or a bad ID as something that doesn't exist", async () => {
    const { people, file } = await newWorkspace(db);
    const body = { requestId: requestId(), version: 1, input: { reason } };
    for (const path of [`submissions/${file.id}/approve`, "submissions/1042/close", `submissions/${requestId()}/close`]) {
      expect((await call(people.assistant, { method: "POST", path, body })).status).toBe(404);
    }
  });
});
