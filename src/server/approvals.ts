import type { Person } from "@/domain/people";
import type { Database } from "@/server/database/client";
import { listPeople } from "@/server/people/manage";
import { listRules } from "@/server/rules/versions";

/** What the Chief Underwriting Officer still has to answer. */
export async function waitingForApproval(db: Database, person: Person): Promise<{ href: string; text: string }[]> {
  const { guides } = await listRules(db, person);
  const { changes } = await listPeople(db, person);
  const access = changes.filter(({ status }) => status === "waiting").length;
  return [
    ...(guides.some(({ status }) => status === "draft") ? [{ href: "/rules", text: "A rule change is waiting for your approval" }] : []),
    ...(access > 0 ? [{ href: "/people", text: access === 1 ? "A change to someone's role or limit is waiting for your approval" : `${access} changes to people's roles or limits are waiting for your approval` }] : []),
  ];
}
