import type { FullView } from "./views";

export const LONGEST_QUESTION = 300;
export const QUESTION_STATUSES = ["waiting", "done", "failed", "stopped"] as const;

/** The same words every time, whatever the agent wrote, so it can never pass off a guess as an answer. */
export const NOT_IN_PAPERS = "That isn't in the papers.";

export interface QuestionAnswer {
  found: boolean;
  text: string;
  sources: string[];
  /** It isn't in the papers, but the broker or the business would know. */
  brokerMayKnow: boolean;
}

/** Something a person asked about a report, and what the agent said. */
export interface AskedQuestion {
  id: string;
  text: string;
  at: string;
  status: (typeof QUESTION_STATUSES)[number];
  /** Why it wasn't answered. */
  problem: string | null;
  answer: QuestionAnswer | null;
}

/** Three things worth asking about this report. The same report always suggests the same three, so the samples' answers can be saved. */
export function suggestedQuestions({ facts, similarCases }: Pick<FullView, "facts" | "similarCases">): string[] {
  const has = (pattern: RegExp) => facts.some(({ key }) => pattern.test(key));
  return [
    ...(has(/^history\.claims\.1\./) ? ["What caused the claims?"] : []),
    ...(has(/\.exposures$/) ? ["What is next to the buildings?"] : []),
    ...(similarCases.length ? ["How did similar cases turn out?"] : []),
    "What does the business do each day?",
    "How are the buildings protected from fire?",
    "How old are the buildings?",
  ].slice(0, 3);
}
