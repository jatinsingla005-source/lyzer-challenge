import { and, eq, lt } from "drizzle-orm";
import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { requireVariable } from "@/config/environment";
import type { Person } from "@/domain/people";
import { database, type Database } from "@/server/database/client";
import { sessions, users, workspaces } from "@/server/database/schema";
import { demoSignIn } from "./demo";

const HOUR = 60 * 60;

function createAuth(db: Database) {
  const url = requireVariable("APP_URL");
  return betterAuth({
    appName: "Tarnfield Ledger",
    baseURL: url,
    trustedOrigins: [new URL(url).origin],
    secret: requireVariable("AUTH_SECRET"),
    database: drizzleAdapter(db, { provider: "pg", schema: { user: users, session: sessions } }),
    session: {
      // Someone who stops using the product for 12 hours is signed out.
      expiresIn: 12 * HOUR,
      updateAge: HOUR / 4,
      additionalFields: { workspaceId: { type: "string", required: true, input: false } },
    },
    rateLimit: { enabled: true, window: 60, max: 100 },
    advanced: {
      cookiePrefix: "ledger",
      // People are added by us and there are no passwords, so the tables and fields it checks for would never be used.
      database: { generateId: false, validateSchema: false },
      // Railway sets this header itself, so a visitor can't choose their own address.
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
    },
    telemetry: { enabled: false },
    plugins: [demoSignIn(db)],
  });
}

const shared = globalThis as typeof globalThis & { ledgerAuth?: ReturnType<typeof createAuth> };
export const auth = () => (shared.ledgerAuth ??= createAuth(database()));

export interface SignedIn {
  person: Person;
  /** Cookies that keep an active session alive. Send them with the response. */
  cookies: string[];
}

/**
 * Who is making this request. The role, limit and active status are read from the database
 * every time, so a change or a deactivation takes effect at once.
 */
export async function signedIn(headers: Headers, { refresh = true } = {}): Promise<SignedIn | null> {
  const { response, headers: sent } = await auth().api.getSession({
    headers,
    query: { disableRefresh: !refresh },
    returnHeaders: true,
  });
  if (!response) return null;
  const { workspaceId, userId } = response.session;
  const db = database();
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.workspaceId, workspaceId), eq(users.id, userId), eq(users.active, true)));
  if (!user) return null;

  const hourAgo = new Date(Date.now() - HOUR * 1000);
  await db
    .update(workspaces)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(workspaces.id, workspaceId), lt(workspaces.lastUsedAt, hourAgo)));
  const { id, name, role, authorityLimit } = user;
  return { person: { kind: "person", id, workspaceId, name, role, authorityLimit }, cookies: sent.getSetCookie() };
}
