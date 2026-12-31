/** The most changes the assistant can ask for in one report. A new round of preparation starts again. */
export const CHANGES_A_REPORT = 5;
export const LONGEST_FEEDBACK = 1_000;

export const CHANGE_STATUSES = ["waiting", "done", "failed", "stopped"] as const;

/** What the agent did about one thing the assistant asked for. */
export interface ChangeAnswer {
  asked: string;
  /** "needs_source" means she gave a new fact, which has to be entered as one before the agents can use it. */
  did: "changed" | "kept" | "needs_source";
  why: string;
}

/** A change to a report that the assistant asked the agents for. */
export interface ReportChange {
  id: string;
  text: string;
  by: string;
  at: string;
  status: (typeof CHANGE_STATUSES)[number];
  /** Why the update failed. */
  problem: string | null;
  answers: ChangeAnswer[];
  /** The version it led to. */
  recommendationId: string | null;
}
