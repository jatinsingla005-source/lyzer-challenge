import type { Role } from "./people";

export type Advised = "quote" | "decline" | "refer";

/**
 * Whether a person decided something other than what the AI recommended. Null when there's nothing to
 * compare: no advice, or advice to refer that was followed, because it leaves quote or decline open.
 */
export const differsFromAdvice = (advised: Advised | undefined, decided: "quote" | "decline", role: Role): boolean | null =>
  advised === undefined || (advised === "refer" && role === "senior_underwriter") ? null : advised !== decided;

const RECOMMENDED = { quote: "quoting it", refer: "referring it", decline: "declining it" } as const;

/** Why a decision was made, when the person wrote no note. It says only what we know, and never puts words in their mouth. */
export function reasonFromAdvice(advised: Advised | undefined, decided: Advised, role: Role): string {
  if (!advised) return "There was no recommendation from the agent.";
  if (advised === "refer" && role === "senior_underwriter") return "The agent recommended a referral, and left this decision to a senior underwriter.";
  return `${advised === decided ? "Agreed with" : "Went against"} the agent, which recommended ${RECOMMENDED[advised]}.`;
}
