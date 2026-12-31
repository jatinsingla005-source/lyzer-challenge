import { createHmac, randomUUID } from "node:crypto";
import { globSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Person } from "@/domain/people";
import type { Database } from "@/server/database/client";
import { sessions } from "@/server/database/schema";

export const APP_URL = "http://localhost:3000";
const SECRET = "tests-only-not-a-real-secret-0123456789";

/** Call before the first request, because sign-in reads its settings once. */
export function useApi(): void {
  Object.assign(process.env, { APP_URL, AUTH_SECRET: SECRET, DEMO_MODE: "true" });
}

type Method = "GET" | "POST";
type Handler = (request: Request, context: { params: Promise<Record<string, string> | undefined> }) => Promise<Response>;
type RouteModule = Partial<Record<Method, Handler>>;

const ROOT = "src/app/api";
/** Every API route in the product, found on disk, such as "submissions/[id]/audit". Fixed names come before variable ones, as in Next.js. */
export const ROUTE_FILES = globSync(`${ROOT}/**/route.ts`)
  .map((file) => file.slice(ROOT.length + 1, -"/route.ts".length))
  .sort((a, b) => a.split("[").length - b.split("[").length || a.localeCompare(b));

export const loadRoute = (route: string): Promise<RouteModule> => import(pathToFileURL(resolve(ROOT, route, "route.ts")).href);

function match(route: string, path: string): Record<string, string> | undefined {
  const [pattern, parts] = [route.split("/"), path.split("/")];
  if (pattern.length !== parts.length) return undefined;
  const params: Record<string, string> = {};
  for (const [index, part] of pattern.entries()) {
    const value = parts[index]!;
    if (part.startsWith("[")) params[part.slice(1, -1)] = decodeURIComponent(value);
    else if (part !== value) return undefined;
  }
  return params;
}

export interface Reply {
  status: number;
  // The tests check these shapes themselves.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  response: Response;
}

/** Sends a request to the route that Next.js would choose for this address. */
export async function send(method: Method, path: string, { cookie, body, headers = {} }: { cookie?: string; body?: unknown; headers?: HeadersInit } = {}): Promise<Reply> {
  for (const route of ROUTE_FILES) {
    const params = match(route, path);
    if (!params) continue;
    const handler = (await loadRoute(route))[method];
    if (!handler) throw new Error(`${route} has no ${method}.`);
    const all = new Headers({ origin: APP_URL, "content-type": "application/json", "x-real-ip": "203.0.113.7", ...(cookie ? { cookie } : {}) });
    new Headers(headers).forEach((value, name) => (value ? all.set(name, value) : all.delete(name)));
    const request = new Request(`${APP_URL}/api/${path}`, {
      method,
      headers: all,
      ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) } : {}),
    });
    // The built app passes no params at all when an address has no variable part.
    const response = await handler(request, { params: Promise.resolve(route.includes("[") ? params : undefined) });
    const isJson = response.headers.get("content-type")?.includes("json");
    return { status: response.status, body: isJson ? await response.clone().json() : undefined, response };
  }
  throw new Error(`No route for ${path}.`);
}

/** The cookies a browser would send back after this response. */
export const cookiesFrom = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]!)
    .filter((cookie) => !cookie.endsWith("="))
    .join("; ");

/** Signs a person in the way the product does, and returns their cookie. */
export async function signIn(db: Database, person: Person): Promise<string> {
  const token = randomUUID();
  await db
    .insert(sessions)
    .values({ workspaceId: person.workspaceId, userId: person.id, token, expiresAt: new Date(Date.now() + 12 * 60 * 60_000) });
  const signature = createHmac("sha256", SECRET).update(token).digest("base64");
  return `ledger.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}
