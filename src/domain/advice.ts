import type { Role } from "./people";

export type Advised = "quote" | "decline" | "refer";

/**
 * Whether a person decided something other than what the AI recommended. Null when there's nothing to
 * compare: no advice, or advice to refer that was followed, because it leaves quote or decline open.
 */
export const differsFromAdvice = (advised: Advised | undefined, decided: "quote" | "decline", role: Role): boolean | null =>
  advised === undefined || (advised === "refer" && role === "senior_underwriter") ? null : advised !== decided;
