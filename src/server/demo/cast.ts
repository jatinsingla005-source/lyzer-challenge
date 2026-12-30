import { type Role, ROLES } from "@/domain/people";
import { DEMO_PEOPLE } from "@/server/workspaces/create";

const DOES: Record<Role, string> = {
  assistant: "Checks what the AI agents prepared, asks brokers for what's missing, and sends finished files to an underwriter.",
  underwriter: "Reviews each finished file, then quotes, declines or refers it. Can quote up to $25 million.",
  senior_underwriter: "Decides the submissions that are referred up.",
  compliance_lead: "Clears or confirms possible sanctions matches, and checks the record.",
  operations_head: "Manages people and drafts rule changes.",
  chief_underwriting_officer: "Approves rule changes and authority limits.",
};

export interface DemoPerson {
  name: string;
  does: string;
}

/** The invented people a visitor can continue as, and what each one does. */
export const DEMO_CAST = Object.fromEntries(ROLES.map((role) => [role, { name: DEMO_PEOPLE[role].name, does: DOES[role] }])) as Record<Role, DemoPerson>;

export const inDemo = () => process.env.DEMO_MODE === "true";
