import type { Person, Role } from "./people";
import { can } from "./permissions";

/** The first screen for each role: the work that waits for them. */
export const HOME: Record<Role, string> = {
  assistant: "Submissions",
  underwriter: "Decisions",
  senior_underwriter: "Decisions",
  compliance_lead: "Holds",
  operations_head: "Submissions",
  chief_underwriting_officer: "Records",
};

export interface NavigationLink {
  href: string;
  label: string;
}

/** Only screens the person can use. The server checks again when one is opened. */
export function linksFor(person: Person): NavigationLink[] {
  return [
    { href: "/", label: HOME[person.role] },
    ...(person.role === "compliance_lead" ? [{ href: "/records", label: "Records" }] : []),
    ...(can(person, "see_people").allowed === true ? [{ href: "/people", label: "People" }] : []),
    ...(can(person, "see_results").allowed === true ? [{ href: "/results", label: "Results" }] : []),
    { href: "/rules", label: "Rules" },
  ];
}
