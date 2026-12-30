import { and, asc, eq } from "drizzle-orm";
import type { GenericEndpointContext } from "@better-auth/core";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth/types";
import { z } from "zod";
import { type Role, ROLES } from "@/domain/people";
import { recordEvent } from "@/server/audit";
import type { Database } from "@/server/database/client";
import { sessions, users, workspaces } from "@/server/database/schema";
import { createWorkspace } from "@/server/workspaces/create";

export const DEMO_SIGN_IN = "/sign-in/demo";
export const DEMO_START_AGAIN = "/demo/start-again";

/** A visitor who returns within 30 days gets their own workspace back. Nothing deletes old ones. */
const REMEMBERED_SECONDS = 30 * 24 * 60 * 60;

const requireDemoMode = () => {
  if (process.env.DEMO_MODE !== "true") throw new APIError("FORBIDDEN", { message: "Demo sign-in is switched off." });
};

/**
 * Lets a visitor continue as one of the invented people, with no password. It can only ever
 * open a demo workspace, so it can't be a way in to real accounts.
 */
export function demoSignIn(db: Database) {
  const memoryCookie = (ctx: GenericEndpointContext) =>
    ctx.context.createAuthCookie("demo_workspace", { maxAge: REMEMBERED_SECONDS });

  /** The workspace this visitor used last, so switching role doesn't lose their work. */
  async function rememberedWorkspace(ctx: GenericEndpointContext): Promise<string | undefined> {
    const session = await getSessionFromCtx(ctx, { disableRefresh: true });
    const id =
      (session?.session as { workspaceId?: string } | undefined)?.workspaceId ??
      (await ctx.getSignedCookie(memoryCookie(ctx).name, ctx.context.secret));
    if (!z.uuid().safeParse(id).success) return undefined;
    const [workspace] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(and(eq(workspaces.id, id as string), eq(workspaces.kind, "demo")));
    return workspace?.id;
  }

  async function continueAs(ctx: GenericEndpointContext, workspaceId: string, role: Role) {
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.workspaceId, workspaceId), eq(users.role, role), eq(users.active, true)))
      .orderBy(asc(users.createdAt), asc(users.name))
      .limit(1);
    if (!user) throw new APIError("CONFLICT", { message: "Nobody active has this role." });

    const previous = await getSessionFromCtx(ctx, { disableRefresh: true });
    const session = await ctx.context.internalAdapter.createSession(user.id, false, { workspaceId });
    if (previous) await db.delete(sessions).where(eq(sessions.id, previous.session.id));
    await db.transaction(async (tx) => {
      await tx.update(workspaces).set({ lastUsedAt: new Date() }).where(eq(workspaces.id, workspaceId));
      const { id, name, role, authorityLimit } = user;
      await recordEvent(tx, { actor: { kind: "person", id, workspaceId, name, role, authorityLimit }, event: "person.signed_in" });
    });

    await setSessionCookie(ctx, { session, user });
    const { name, attributes } = memoryCookie(ctx);
    await ctx.setSignedCookie(name, workspaceId, ctx.context.secret, attributes);
    return ctx.json({ name: user.name, role: user.role });
  }

  return {
    id: "demo-sign-in",
    // Signing out looks for linked social accounts. We have none and no table for them, so it logged an error each time.
    init: ({ adapter }) => ({
      context: { adapter: { ...adapter, findMany: async (query) => (query.model === "account" ? [] : adapter.findMany(query)) } },
    }),
    endpoints: {
      signInDemo: createAuthEndpoint(DEMO_SIGN_IN, { method: "POST", body: z.strictObject({ role: z.enum(ROLES) }) }, async (ctx) => {
        requireDemoMode();
        const workspaceId = (await rememberedWorkspace(ctx)) ?? (await createWorkspace(db)).id;
        return continueAs(ctx, workspaceId, ctx.body.role);
      }),
      /** Records can't be deleted, so starting again means a new workspace. The old one stays as it was. */
      startAgain: createAuthEndpoint(DEMO_START_AGAIN, { method: "POST" }, async (ctx) => {
        requireDemoMode();
        const current = await getSessionFromCtx(ctx, { disableRefresh: true });
        if (!current) throw new APIError("UNAUTHORIZED", { message: "Sign in to continue." });
        const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, current.user.id));
        const [workspace] = await db
          .select({ kind: workspaces.kind })
          .from(workspaces)
          .where(eq(workspaces.id, (current.session as unknown as { workspaceId: string }).workspaceId));
        if (!user || workspace?.kind !== "demo") throw new APIError("FORBIDDEN", { message: "Only a demo can be started again." });
        return continueAs(ctx, (await createWorkspace(db)).id, user.role);
      }),
    },
    rateLimit: [
      { pathMatcher: (path) => path === DEMO_SIGN_IN, window: 60, max: 30 },
      { pathMatcher: (path) => path === DEMO_START_AGAIN, window: 60, max: 5 },
    ],
  } satisfies BetterAuthPlugin;
}
