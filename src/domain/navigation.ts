import type { Person, Role } from "./people";
import { can } from "./permissions";

/** The first screen for each role: the work that waits for them. */
export const HOME: Record<Role, string> = {
  assistant: "Home",
  underwriter: "Home",
  senior_underwriter: "Decisions",
  compliance_lead: "Holds",
  operations_head: "Submissions",
  chief_underwriting_officer: "Records",
};

/** The two ways in that a visitor starts with. */
export const DESKS = {
  assistant: { path: "/assistant", title: "Prepare reports" },
  underwriter: { path: "/underwriter", title: "Decide reports" },
} as const satisfies Partial<Record<Role, { path: string; title: string }>>;

export interface NavigationLink {
  href: string;
  label: string;
}

/** These two work on cases all day, so their menu follows a case through. The rules are under their name. */
export const WORKS_IN_REPORTS: readonly Role[] = ["assistant", "underwriter"];

const CASE_WORK: readonly NavigationLink[] = [
  { href: "/cases", label: "Cases" },
  { href: "/approvals", label: "Approvals" },
  { href: "/reports", label: "Reports" },
  { href: "/settings", label: "Settings" },
];

/** Only screens the person can use. The server checks again when one is opened. */
export function linksFor(person: Person): NavigationLink[] {
  return [
    { href: "/", label: HOME[person.role] },
    ...(WORKS_IN_REPORTS.includes(person.role) ? CASE_WORK : []),
    ...(person.role === "compliance_lead" ? [{ href: "/records", label: "Records" }] : []),
    ...(can(person, "see_people").allowed === true ? [{ href: "/people", label: "People" }] : []),
    ...(can(person, "see_results").allowed === true ? [{ href: "/results", label: "Results" }] : []),
    ...(WORKS_IN_REPORTS.includes(person.role) ? [] : [{ href: "/rules", label: "Rules" }]),
  ];
}
