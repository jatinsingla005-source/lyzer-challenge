import type { Refusal } from "@/domain/permissions";

export type ProblemCode = "signed_out" | "hidden" | "refused" | "changed" | "conflict" | "invalid" | "too_many" | "unavailable";

const HTTP_STATUS: Record<ProblemCode, number> = {
  signed_out: 401,
  hidden: 404,
  refused: 403,
  changed: 409,
  conflict: 409,
  invalid: 422,
  too_many: 429,
  unavailable: 503,
};

/** An expected problem, with a message that's safe to show. Anything else is a bug and stays private. */
export class Problem extends Error {
  readonly status: number;
  constructor(
    readonly code: ProblemCode,
    message: string,
    /** Why permission was refused, so the screen can offer the right next step. */
    readonly why?: Refusal["why"],
  ) {
    super(message);
    this.status = HTTP_STATUS[code];
  }
}

export function refusalProblem({ why, message }: Refusal): Problem {
  if (why === "hidden") return new Problem("hidden", message, why);
  return new Problem(why === "status" ? "conflict" : "refused", message, why);
}

export const changedProblem = () =>
  new Problem("changed", "This file changed since you opened it. Check what's new, then try again.");
