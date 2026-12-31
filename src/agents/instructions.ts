import { ANALYST_INSTRUCTIONS } from "./analyst";
import { CHECKER_INSTRUCTIONS } from "./checker";
import { DRAFTER_INSTRUCTIONS } from "./drafter";
import { READER_INSTRUCTIONS } from "./reader/prompt";

/** What each agent is always told, exactly as it's sent. */
export const CORE_INSTRUCTIONS = [
  { name: "Reader", does: "Copies the details out of the documents", text: READER_INSTRUCTIONS },
  { name: "Drafter", does: "Writes the email that asks for what's missing", text: DRAFTER_INSTRUCTIONS },
  { name: "Analyst", does: "Looks into the submission and recommends", text: ANALYST_INSTRUCTIONS },
  { name: "Checker", does: "Looks for mistakes in the Analyst's work", text: CHECKER_INSTRUCTIONS },
] as const;
