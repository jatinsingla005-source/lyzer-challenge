export const ROLES = [
  "assistant",
  "underwriter",
  "senior_underwriter",
  "compliance_lead",
  "operations_head",
  "chief_underwriting_officer",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_NAMES: Record<Role, string> = {
  assistant: "Assistant",
  underwriter: "Underwriter",
  senior_underwriter: "Senior underwriter",
  compliance_lead: "Compliance lead",
  operations_head: "Head of Underwriting Operations",
  chief_underwriting_officer: "Chief Underwriting Officer",
};

/** The six invented people in every demo workspace. Daniel's limit matches the referral rule. */
export const DEMO_PEOPLE: Record<Role, { name: string; authorityLimit?: number }> = {
  assistant: { name: "Maya Brooks" },
  underwriter: { name: "Daniel Reyes", authorityLimit: 25_000_000 },
  senior_underwriter: { name: "Ellen Park" },
  compliance_lead: { name: "Thomas Reed" },
  operations_head: { name: "Dana Whitfield" },
  chief_underwriting_officer: { name: "Victoria Lane" },
};

export const AGENTS = ["reader", "analyst", "checker", "drafter", "answerer"] as const;
export type AgentName = (typeof AGENTS)[number];
export const AGENT_NAMES: Record<string, string> = { reader: "Reader", analyst: "Analyst", checker: "Checker", drafter: "Drafter", answerer: "Answerer" } satisfies Record<AgentName, string>;

export interface Person {
  kind: "person";
  id: string;
  workspaceId: string;
  name: string;
  role: Role;
  /** The largest total insured value this person may quote. Null means it doesn't apply or has no limit. */
  authorityLimit: number | null;
}

/** Agents have their own identity. They never act as a person. */
export interface Agent {
  kind: "agent";
  workspaceId: string;
  name: AgentName;
}

/** The product's own code, such as the rules or a scheduled job. */
export interface System {
  kind: "system";
  workspaceId: string;
}

export type Actor = Person | Agent | System;

/** The active person with the fewest open files. The first in the list wins a tie, so the result is predictable. */
export function leastBusy<T extends { openFiles: number }>(people: readonly T[]): T | undefined {
  return people.reduce<T | undefined>((best, each) => (best && best.openFiles <= each.openFiles ? best : each), undefined);
}
