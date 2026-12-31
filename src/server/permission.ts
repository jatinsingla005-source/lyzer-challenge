import type { Person } from "@/domain/people";
import { type Action, can } from "@/domain/permissions";
import type { Database } from "@/server/database/client";
import { refusalProblem } from "@/server/problems";
import { recordRefusal } from "./files/change";

/** For anything done to the product rather than to one file. Refusals are recorded. */
export async function requirePermission(db: Database, person: Person, action: Action): Promise<void> {
  const permission = can(person, action);
  if (permission.allowed !== false) return;
  await recordRefusal(db, person, action, null, permission.why);
  throw refusalProblem(permission);
}
