import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { policyEntries } from "./schema";

export interface PricingRequest {
  decisionId: string;
  workspaceId: string;
  reference: string;
  insuredName: string;
  conditions: string | null;
}

export interface PolicyEntry extends PricingRequest {
  state: "awaiting_pricing" | "on_hold";
}

/** Everything Tarnfield Ledger may ask of the policy system. A real one would sit behind the same three calls. */
export interface PolicySystem {
  /** Asking twice for the same decision creates one entry. */
  requestPricing(request: PricingRequest): Promise<void>;
  /** Stops work on an entry because its decision is being looked at again. */
  hold(workspaceId: string, decisionId: string): Promise<void>;
  find(workspaceId: string, decisionId: string): Promise<PolicyEntry | undefined>;
}

export function standInPolicySystem(db: NodePgDatabase<Record<string, unknown>>): PolicySystem {
  const entry = (workspaceId: string, decisionId: string) =>
    and(eq(policyEntries.workspaceId, workspaceId), eq(policyEntries.decisionId, decisionId));
  return {
    async requestPricing(request) {
      await db
        .insert(policyEntries)
        .values({ ...request, state: "awaiting_pricing" })
        .onConflictDoNothing();
    },
    async hold(workspaceId, decisionId) {
      await db.update(policyEntries).set({ state: "on_hold", updatedAt: new Date() }).where(entry(workspaceId, decisionId));
    },
    async find(workspaceId, decisionId) {
      const [found] = await db.select().from(policyEntries).where(entry(workspaceId, decisionId));
      return found;
    },
  };
}
