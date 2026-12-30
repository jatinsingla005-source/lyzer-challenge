import { z } from "zod";
import { isoDate } from "./dates";

export const brokerSchema = z.strictObject({
  firm: z.string().min(1),
  authorised: z.boolean(),
  contact: z.string().min(1),
  email: z.email(),
});
export type Broker = z.infer<typeof brokerSchema>;

export const sanctionsEntrySchema = z.strictObject({
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)),
});
export type SanctionsEntry = z.infer<typeof sanctionsEntrySchema>;

/** An earlier submission, kept so the same business from another broker is noticed. */
export const recentSubmissionSchema = z.strictObject({
  reference: z.string().min(1),
  insuredName: z.string().min(1),
  addresses: z.array(z.string().min(1)),
  brokerFirm: z.string().min(1),
  receivedOn: isoDate,
});
export type RecentSubmission = z.infer<typeof recentSubmissionSchema>;

export const pastDecisionSchema = z.strictObject({
  id: z.string().regex(/^P\d{2}$/),
  insuredName: z.string().min(1),
  operations: z.string().min(1),
  states: z.array(z.string().length(2)).min(1),
  totalValue: z.int().positive(),
  oldestBuilding: z.int(),
  claimsCount: z.int().nonnegative(),
  claimsTotal: z.int().nonnegative(),
  issue: z.string().min(1),
  decision: z.enum(["quote", "decline", "refer"]),
  conditions: z.string().optional(),
  reason: z.string().min(1),
  decidedBy: z.enum(["underwriter", "senior underwriter"]),
  decidedOn: isoDate,
  whatHappenedNext: z.string().min(1),
});
export type PastDecision = z.infer<typeof pastDecisionSchema>;

export interface Registers {
  brokers: readonly Broker[];
  sanctions: readonly SanctionsEntry[];
  recentSubmissions: readonly RecentSubmission[];
}
