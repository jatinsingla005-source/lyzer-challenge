import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireVariable } from "@/config/environment";
import type { Person } from "@/domain/people";
import { signedIn } from "@/server/auth";
import { database, type Database } from "@/server/database/client";
import { auditEvents } from "@/server/database/schema";
import { databaseError, kindOf } from "@/server/errors";
import { changedProblem, Problem } from "@/server/problems";

const LARGEST_BODY = 1_000_000;

/** Every click carries an ID, so the same click sent twice counts once. */
export const requestId = z.uuid();
export const click = z.strictObject({ requestId });

type Params = Record<string, string>;
export interface ApiRequest<B> {
  db: Database;
  person: Person;
  params: Params;
  body: B;
}

const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Browsers always send the origin with a change, so another site can't make one on someone's behalf. */
export function requireSameOrigin(request: Request): void {
  if (request.headers.get("origin") !== new URL(requireVariable("APP_URL")).origin) {
    throw new Problem("refused", "This request didn't come from Tarnfield Ledger.");
  }
}

async function readBody<S extends z.ZodType>(request: Request, schema: S, largest: number): Promise<z.output<S>> {
  const tooLarge = () => new Problem("invalid", "This request is too large.");
  if (Number(request.headers.get("content-length") ?? 0) > largest) throw tooLarge();
  const text = await request.text();
  if (text.length > largest) throw tooLarge();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Problem("invalid", "This request can't be read.");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw new Problem("invalid", result.error.issues[0]!.message);
  return result.data;
}

/** Turns anything thrown into a response that's safe to show. Details of a bug stay out of it. */
export function problemResponse(error: unknown): Response {
  const known =
    error instanceof Problem ? error : ["40P01", "40001"].includes(databaseError(error).code ?? "") ? changedProblem() : undefined;
  if (known) return respond({ error: { code: known.code, message: known.message, why: known.why } }, known.status);
  console.error("Unexpected error:", kindOf(error));
  return respond(
    { error: { code: "unexpected", message: "Something went wrong on our side. Reload the page to see what was saved." } },
    500,
  );
}

async function handle<B>(
  request: Request,
  context: { params: Promise<Params | undefined> },
  readInput: () => Promise<B>,
  work: (request: ApiRequest<B>) => Promise<object | void>,
): Promise<Response> {
  try {
    if (request.method !== "GET") requireSameOrigin(request);
    const user = await signedIn(request.headers);
    if (!user) throw new Problem("signed_out", "Sign in to continue.");
    // Next.js passes nothing when the address has no variable part.
    const params = (await context.params) ?? {};
    if (params.id !== undefined && !z.uuid().safeParse(params.id).success) {
      throw new Problem("hidden", "This doesn't exist, or you don't have access to it.", "hidden");
    }
    const result = await work({ db: database(), person: user.person, params, body: await readInput() });
    const response = result instanceof Response ? result : respond(result ?? {});
    for (const cookie of user.cookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    return problemResponse(error);
  }
}

type RouteHandler = (request: Request, context: { params: Promise<Params | undefined> }) => Promise<Response>;

/** A route that reads. It needs a signed-in person, and the work itself checks what they may see. */
export const reading =
  (work: (request: ApiRequest<undefined>) => Promise<object | void>): RouteHandler =>
  (request, context) =>
    handle(request, context, async () => undefined, work);

/** A route that changes something. */
export const changing =
  <S extends z.ZodType>(
    schema: S,
    work: (request: ApiRequest<z.output<S>>) => Promise<object | void>,
    { largest = LARGEST_BODY } = {},
  ): RouteHandler =>
  (request, context) =>
    handle(request, context, () => readBody(request, schema, largest), work);

/** The part after the last slash, such as an action name. Anything unknown doesn't exist. */
export function oneOf<T extends string>(names: readonly T[], value: string | undefined): T {
  const name = names.find((each) => each === value);
  if (!name) throw new Problem("hidden", "This address doesn't exist.", "hidden");
  return name;
}

/**
 * Runs a change that isn't about one file, once per click. Changes to files have the same
 * protection inside performAction.
 */
export async function once<T extends object | void>(
  { db, person }: Pick<ApiRequest<unknown>, "db" | "person">,
  id: string,
  work: () => Promise<T>,
): Promise<T | { repeated: true }> {
  const alreadyDone = async () => {
    const [event] = await db
      .select({ actorId: auditEvents.actorId })
      .from(auditEvents)
      .where(and(eq(auditEvents.workspaceId, person.workspaceId), eq(auditEvents.requestId, id)));
    if (event && event.actorId !== person.id) throw new Problem("conflict", "This request has already been used. Try again.");
    return event !== undefined;
  };
  if (await alreadyDone()) return { repeated: true };
  try {
    return await work();
  } catch (error) {
    // The same click twice at the same moment. The other one won.
    if (await alreadyDone()) return { repeated: true };
    throw error;
  }
}
