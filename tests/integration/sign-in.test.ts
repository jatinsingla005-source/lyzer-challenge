import { and, count, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Person, type Role, ROLES } from "@/domain/people";
import { checkChain } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { auditEvents, sessions, submissions, users, workspaces } from "@/server/database/schema";
import { assistantHasStarted } from "@/server/demo/first-visit";
import { cookiesFrom, send, signIn, useApi } from "../support/api";
import { newWorkspace, openTestDatabase } from "../support/workspace";

let test: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
beforeAll(async () => {
  useApi();
  test = await openTestDatabase();
  db = test.db;
});
afterAll(() => test.close());
afterEach(() => void (process.env.DEMO_MODE = "true"));

let visitor = 0;
/** Each test is a different visitor, so they don't share a limit on attempts. */
const from = () => ({ "x-real-ip": `203.0.113.${(visitor += 1)}` });
const continueAs = (role: string, cookie?: string, headers: HeadersInit = from()) => send("POST", "auth/sign-in/demo", { cookie, body: { role }, headers });

const personBehind = async (cookie: string) => (await send("GET", "me", { cookie })).body as { id: string; name: string; role: Role };
const workspaceBehind = async (cookie: string) => {
  const [user] = await db.select().from(users).where(eq(users.id, (await personBehind(cookie)).id));
  return user!.workspaceId;
};

describe("demo sign-in", () => {
  it("opens a private workspace with eight submissions, and keeps it when the role changes", async () => {
    let cookie: string | undefined;
    const seen = new Set<string>();
    for (const role of ROLES) {
      const reply = await continueAs(role, cookie);
      expect(reply.status).toBe(200);
      cookie = cookiesFrom(reply.response);
      expect(await personBehind(cookie)).toMatchObject({ role, name: reply.body.name });
      seen.add(await workspaceBehind(cookie));
    }
    expect(seen.size).toBe(1);
    const [workspaceId] = [...seen];
    const [files] = await db.select({ total: count() }).from(submissions).where(eq(submissions.workspaceId, workspaceId!));
    expect(files!.total).toBe(8);
    expect(await db.select().from(sessions).where(eq(sessions.workspaceId, workspaceId!))).toHaveLength(1);
  });

  it("knows whether the visitor has been the assistant yet, in their own workspace only", async () => {
    const started = async (cookie: string) =>
      assistantHasStarted(db, { ...(await personBehind(cookie)), workspaceId: await workspaceBehind(cookie) } as Person);
    const underwriter = cookiesFrom((await continueAs("underwriter")).response);
    await continueAs("assistant");
    expect(await started(underwriter)).toBe(false);
    const assistant = cookiesFrom((await continueAs("assistant", underwriter)).response);
    expect(await started(cookiesFrom((await continueAs("underwriter", assistant)).response))).toBe(true);
  });

  it("gives another visitor a different workspace", async () => {
    const [one, two] = [await continueAs("assistant"), await continueAs("assistant")];
    expect(await workspaceBehind(cookiesFrom(one.response))).not.toBe(await workspaceBehind(cookiesFrom(two.response)));
  });

  it("is refused when DEMO_MODE is off, and creates nothing", async () => {
    const all = async () => (await db.select({ total: count() }).from(workspaces))[0]!.total;
    const before = await all();
    for (const value of ["false", "", undefined]) {
      if (value === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = value;
      expect(await continueAs("assistant")).toMatchObject({ status: 403, body: { error: { code: "refused" } } });
    }
    expect(await all()).toBe(before);
  });

  it("only opens demo workspaces, and only for people who are active", async () => {
    const { workspace, people } = await newWorkspace(db);
    const cookie = await signIn(db, people.assistant);
    await db.update(users).set({ active: false }).where(eq(users.id, people.senior_underwriter.id));
    expect((await continueAs("senior_underwriter", cookie)).status).toBe(409);
    await db.update(workspaces).set({ kind: "evaluation" }).where(eq(workspaces.id, workspace.id));
    const reply = await continueAs("underwriter", cookie);
    expect(await workspaceBehind(cookiesFrom(reply.response))).not.toBe(workspace.id);
    const again = { cookie: await signIn(db, people.assistant), headers: from() };
    expect((await send("POST", "auth/demo/start-again", again)).status).toBe(403);
  });

  it.each([{ role: "agent" }, { role: "assistant", workspaceId: "x" }, {}])("refuses %o", async (body) => {
    expect((await send("POST", "auth/sign-in/demo", { body, headers: from() })).status).toBe(422);
  });

  it("pauses a visitor who keeps trying", async () => {
    process.env.DEMO_MODE = "false";
    const headers = from();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 31; attempt += 1) statuses.push((await continueAs("assistant", undefined, headers)).status);
    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(403));
    expect(statuses[30]).toBe(429);
    expect((await continueAs("assistant")).status).toBe(403);
  });
});

describe("Start again", () => {
  it("opens a new workspace and leaves the old one's record intact", async () => {
    const cookie = cookiesFrom((await continueAs("underwriter")).response);
    const old = await workspaceBehind(cookie);
    const record = () => db.select().from(auditEvents).where(eq(auditEvents.workspaceId, old)).orderBy(auditEvents.position);
    const before = await record();
    expect(before.length).toBeGreaterThan(8);

    const reply = await send("POST", "auth/demo/start-again", { cookie, headers: from() });
    expect(reply).toMatchObject({ status: 200, body: { role: "underwriter" } });
    expect(await workspaceBehind(cookiesFrom(reply.response))).not.toBe(old);
    expect((await record()).slice(0, before.length)).toEqual(before);
    expect(await checkChain(db, old)).toMatchObject({ intact: true });
    expect((await send("GET", "me", { cookie })).status).toBe(401);
  });

  it("needs someone who is signed in", async () => {
    expect((await send("POST", "auth/demo/start-again", { headers: from() })).status).toBe(401);
  });
});

describe("sessions", () => {
  it("ends when someone signs out", async () => {
    const { people } = await newWorkspace(db);
    const cookie = await signIn(db, people.assistant);
    expect((await send("GET", "me", { cookie })).status).toBe(200);
    const logged = vi.spyOn(console, "error");
    expect((await send("POST", "auth/sign-out", { cookie, headers: from() })).status).toBe(200);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
    expect((await send("GET", "me", { cookie })).status).toBe(401);
  });

  it("S47 ends at once when someone is deactivated, and after 12 hours without use", async () => {
    const { people } = await newWorkspace(db);
    const mine = (userId: string) => eq(sessions.userId, userId);
    const cookie = await signIn(db, people.underwriter);
    await db.update(users).set({ active: false }).where(eq(users.id, people.underwriter.id));
    expect((await send("GET", "submissions", { cookie })).status).toBe(401);

    const other = await signIn(db, people.assistant);
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(mine(people.assistant.id));
    expect((await send("GET", "submissions", { cookie: other })).status).toBe(401);
  });

  it("stays alive while someone is working", async () => {
    const { people } = await newWorkspace(db);
    const cookie = await signIn(db, people.assistant);
    const mine = and(eq(sessions.userId, people.assistant.id));
    const nearly = new Date(Date.now() + 60 * 60_000);
    await db.update(sessions).set({ expiresAt: nearly }).where(mine);
    const { response } = await send("GET", "me", { cookie });
    expect(response.headers.getSetCookie().join()).toMatch(/ledger\.session_token=.*HttpOnly.*SameSite=Lax/i);
    const [session] = await db.select().from(sessions).where(mine);
    expect(session!.expiresAt.getTime()).toBeGreaterThan(nearly.getTime() + 60 * 60_000);
  });

  it("uses the role someone has now, not the one they signed in with", async () => {
    const { people } = await newWorkspace(db);
    const cookie = await signIn(db, people.assistant);
    await db.update(users).set({ role: "compliance_lead" }).where(eq(users.id, people.assistant.id));
    expect((await personBehind(cookie)).role).toBe("compliance_lead");
  });

  it("refuses a cookie that was changed", async () => {
    const { people } = await newWorkspace(db);
    const cookie = await signIn(db, people.assistant);
    const forged = cookie.replace(/=(.)/, (_, first: string) => `=${first === "a" ? "b" : "a"}`);
    expect((await send("GET", "me", { cookie: forged })).status).toBe(401);
  });
});
