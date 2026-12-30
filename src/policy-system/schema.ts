import { pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const policySchema = pgSchema("policy_system");

/** The stand-in policy system's own records. It has no links to our tables, just as a real one wouldn't. */
export const policyEntries = policySchema.table("policy_entries", {
  /** The decision's ID, so asking twice creates one entry. */
  decisionId: uuid("decision_id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  reference: text("reference").notNull(),
  insuredName: text("insured_name").notNull(),
  conditions: text("conditions"),
  state: text("state").$type<"awaiting_pricing" | "on_hold">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
