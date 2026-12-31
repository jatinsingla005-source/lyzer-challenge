import { formatDollars, categoryOf, type RuleId } from "./guide";
import type { Actor, Person, Role } from "./people";
import { STATUS_NAMES, type Status } from "./statuses";

/** What permissions need to know about a file. */
export interface FileAccess {
  workspaceId: string;
  status: Status;
  /** It has been with an underwriter at least once. */
  sent: boolean;
  /** The underwriter who referred it, while the referral stands. */
  referredBy: string | null;
  assigned: { assistant: string | null; underwriter: string | null; senior: string | null };
  /** The person behind the current decision. */
  decidedBy: string | null;
  replySent: boolean;
  totalValue: number | null;
  failedRules: readonly RuleId[];
  /** Compliance confirmed a sanctions match and closed it. */
  closedByCompliance: boolean;
  /** The agents are working on a change the assistant asked for. */
  updating: boolean;
}

const withCompliance = ({ status, closedByCompliance }: FileAccess) => status === "compliance_hold" || closedByCompliance;

/** From nothing at all to the whole file. "count" means it only adds to a total. */
export type Visibility = "none" | "count" | "status" | "full";

type Stage = "not_sent" | "sent" | "referred";

function stageOf({ status, sent, referredBy }: FileAccess): Stage {
  const referred = status === "with_senior" || ((status === "decided" || status === "closed") && referredBy !== null);
  return referred ? "referred" : sent ? "sent" : "not_sent";
}

const VISIBILITY: Record<Stage, Record<Role, Visibility | "own_referrals">> = {
  not_sent: {
    assistant: "full",
    underwriter: "none",
    senior_underwriter: "none",
    compliance_lead: "full",
    operations_head: "status",
    chief_underwriting_officer: "count",
  },
  sent: {
    assistant: "full",
    underwriter: "full",
    senior_underwriter: "full",
    compliance_lead: "full",
    operations_head: "status",
    chief_underwriting_officer: "full",
  },
  referred: {
    assistant: "status",
    underwriter: "own_referrals",
    senior_underwriter: "full",
    compliance_lead: "full",
    operations_head: "status",
    chief_underwriting_officer: "full",
  },
};

export function visibilityOf(person: Person, file: FileAccess): Visibility {
  if (person.workspaceId !== file.workspaceId) return "none";
  const cell = VISIBILITY[stageOf(file)][person.role];
  const level = cell === "own_referrals" ? (file.referredBy === person.id ? "full" : "none") : cell;
  // Everyone else sees only where a possible sanctions match has got to, during the check and after it's confirmed.
  return withCompliance(file) && person.role !== "compliance_lead" && level === "full" ? "status" : level;
}

export const isAssigned = (person: Person, { assigned }: FileAccess) =>
  [assigned.assistant, assigned.underwriter, assigned.senior].includes(person.id);

export type Refusal = {
  allowed: false;
  /** "hidden" must look the same as a file that doesn't exist. */
  why: "hidden" | "role" | "status" | "authority" | "appetite" | "not_yours";
  message: string;
};
/** "hold" means an agent asked, and a person has to approve it. */
export type Permission = { allowed: true } | { allowed: "hold" } | Refusal;

const YES: Permission = { allowed: true };
const refuse = (why: Refusal["why"], message: string): Refusal => ({ allowed: false, why, message });

interface Rule {
  roles: readonly Role[];
  /** Statuses the file must be in. Left out when any status will do. */
  statuses?: readonly Status[];
  /** It shows what's in the file, so seeing only the status isn't enough. */
  needsFullView?: true;
  check?: (person: Person, file: FileAccess) => Permission;
}

const WITH_BROKER_QUESTIONS = ["needs_information", "waiting_for_broker", "ready_to_send"] as const;
const DECIDING = ["with_underwriter", "with_senior"] as const;

/** A referred file is out of the underwriter's hands. */
function decidable(person: Person, file: FileAccess): Permission {
  return person.role === "underwriter" && file.status === "with_senior"
    ? refuse("status", "This file has been referred, so a senior underwriter decides it.")
    : YES;
}

function quotable(person: Person, file: FileAccess): Permission {
  const decision = decidable(person, file);
  if (decision.allowed !== true) return decision;
  const failed = new Set(file.failedRules.map(categoryOf));
  if (person.role === "underwriter") {
    if (failed.has("appetite")) return refuse("appetite", "This is outside the appetite guide. You can decline it or refer it.");
    if (failed.has("referral")) return refuse("authority", "This is above your authority. Refer it to a senior underwriter.");
  }
  if (person.authorityLimit !== null) {
    if (file.totalValue === null) return refuse("authority", "The total insured value isn't known, so this can't be quoted.");
    if (file.totalValue > person.authorityLimit) {
      return refuse(
        "authority",
        `The total insured value of ${formatDollars(file.totalValue)} is above your limit of ${formatDollars(person.authorityLimit)}.`,
      );
    }
  }
  return YES;
}

function reopenable(person: Person, file: FileAccess): Permission {
  if (person.role === "senior_underwriter") return YES;
  if (file.decidedBy !== person.id) return refuse("not_yours", "Only the person who decided this file or a senior underwriter can reopen it.");
  return file.replySent ? refuse("status", "The broker has been told, so only a senior underwriter can reopen this file.") : YES;
}

/** Who holds the file for deciding. This differs from `decidedBy` once a leaver's files are handed over. */
const deciderOf = ({ referredBy, assigned }: FileAccess) => (referredBy ? assigned.senior : assigned.underwriter);

const notUpdating = (_: Person, { updating }: FileAccess): Permission =>
  updating ? refuse("status", "The report is being updated. Wait for the new version, then try again.") : YES;

/** The assistant asks before sending a report on. After that, it's for whoever decides it. */
function askable(person: Person, file: FileAccess): Permission {
  const theirs: readonly Status[] = person.role === "assistant" ? ["ready_to_send"] : DECIDING;
  return theirs.includes(file.status) ? decidable(person, file) : refuse("status", `This can't be done while the file is "${STATUS_NAMES[file.status]}".`);
}

const namesVisible = (person: Person, file: FileAccess): Permission =>
  isAssigned(person, file) ? YES : refuse("not_yours", "Only the people assigned to this file can see claimant names.");

const RULES = {
  correct_fact: { roles: ["assistant"], statuses: WITH_BROKER_QUESTIONS },
  settle_contradiction: { roles: ["assistant"], statuses: WITH_BROKER_QUESTIONS },
  /** Two businesses in one email. The chosen documents become a file of their own. */
  split_file: { roles: ["assistant"], statuses: WITH_BROKER_QUESTIONS },
  add_note: { roles: ["assistant"] },
  prepare_by_hand: { roles: ["assistant"], statuses: ["failed"] },
  retry: { roles: ["assistant"], statuses: ["failed"] },
  send_email: {
    roles: ["assistant"],
    check: (_, file) =>
      withCompliance(file)
        ? refuse("status", "Compliance is handling this file, so no email can be sent about it.")
        : file.status === "decided"
          ? refuse("not_yours", "The person who decided this file sends the reply.")
          : YES,
  },
  send_decision_email: {
    roles: ["underwriter", "senior_underwriter"],
    statuses: ["decided"],
    check: (person, file) =>
      [file.decidedBy, deciderOf(file)].includes(person.id)
        ? YES
        : refuse("not_yours", "The person who decided this file sends the reply."),
  },
  /** Feedback on the agents' report, before the underwriter sees it. */
  request_change: { roles: ["assistant"], statuses: ["ready_to_send"], check: notUpdating },
  /** A question about the report. The answer changes nothing. */
  ask: { roles: ["assistant", "underwriter", "senior_underwriter"], needsFullView: true, check: askable },
  send_to_underwriter: { roles: ["assistant"], statuses: ["ready_to_send"], check: notUpdating },
  quote: { roles: ["underwriter", "senior_underwriter"], statuses: DECIDING, check: quotable },
  decline: { roles: ["underwriter", "senior_underwriter"], statuses: DECIDING, check: decidable },
  acknowledge_concern: { roles: ["underwriter", "senior_underwriter"], statuses: DECIDING, check: decidable },
  reopen: { roles: ["underwriter", "senior_underwriter"], statuses: ["decided"], check: reopenable },
  clear_match: { roles: ["compliance_lead"], statuses: ["compliance_hold"] },
  confirm_match: { roles: ["compliance_lead"], statuses: ["compliance_hold"] },
  refer: { roles: ["underwriter"], statuses: ["with_underwriter"] },
  ask_for_more: { roles: ["underwriter", "senior_underwriter"], statuses: DECIDING, check: decidable },
  close: {
    roles: ["assistant"],
    statuses: ["preparing", "needs_information", "waiting_for_broker", "ready_to_send", "with_underwriter", "with_senior", "failed"],
  },
  reassign: { roles: ["operations_head"] },
  reveal_names: { roles: ["assistant", "underwriter", "senior_underwriter"], needsFullView: true, check: namesVisible },
  /** The broker's own files can hold claimant names, so they follow the same rule. */
  open_original: { roles: ["assistant", "underwriter", "senior_underwriter"], needsFullView: true, check: namesVisible },
  read_audit: {
    roles: ["assistant", "underwriter", "senior_underwriter", "compliance_lead", "chief_underwriting_officer"],
    needsFullView: true,
    check: (person, file) =>
      person.role === "compliance_lead" || person.role === "chief_underwriting_officer" || isAssigned(person, file)
        ? YES
        : refuse("not_yours", "You can read the audit record of files assigned to you."),
  },
  export_audit: { roles: ["compliance_lead"], needsFullView: true },
  sort_email: { roles: ["assistant"] },
  upload_submission: { roles: ["assistant"] },
  manage_people: { roles: ["operations_head"] },
  see_people: { roles: ["operations_head", "chief_underwriting_officer"] },
  request_access_change: { roles: ["operations_head"] },
  approve_access_change: { roles: ["chief_underwriting_officer"] },
  draft_rules: { roles: ["operations_head"] },
  approve_rules: { roles: ["chief_underwriting_officer"] },
  see_every_version: { roles: ["compliance_lead", "operations_head", "chief_underwriting_officer"] },
  see_results: { roles: ["compliance_lead", "operations_head", "chief_underwriting_officer"] },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof RULES;
export const ACTIONS = Object.keys(RULES) as Action[];

/** Done to the product rather than to one file. */
const PRODUCT_ACTIONS: readonly Action[] = [
  "sort_email",
  "upload_submission",
  "manage_people",
  "see_people",
  "request_access_change",
  "approve_access_change",
  "draft_rules",
  "approve_rules",
  "see_every_version",
  "see_results",
];
export const FILE_ACTIONS = ACTIONS.filter((action) => !PRODUCT_ACTIONS.includes(action));

/** The only things an agent may ask for. Each one waits for a person. */
const HELD_FOR_AGENTS: readonly Action[] = ["send_email"];

const NOT_FOUND = "This file doesn't exist, or you don't have access to it.";

/** The one place that decides who may do what. Pass the file for anything done to a file. */
export function can(actor: Actor, action: Action, file?: FileAccess): Permission {
  if (file && actor.workspaceId !== file.workspaceId) return refuse("hidden", NOT_FOUND);
  if (actor.kind !== "person") {
    if (actor.kind === "agent" && HELD_FOR_AGENTS.includes(action) && !(file && withCompliance(file))) return { allowed: "hold" };
    return refuse("role", "Only a person can do this.");
  }
  if (file && ["none", "count"].includes(visibilityOf(actor, file))) return refuse("hidden", NOT_FOUND);

  const rule: Rule = RULES[action];
  if (!rule.roles.includes(actor.role)) return refuse("role", "Your role can't do this.");
  if (!file) return YES;
  if (rule.statuses && !rule.statuses.includes(file.status)) {
    return refuse("status", `This can't be done while the file is "${STATUS_NAMES[file.status]}".`);
  }
  if (rule.needsFullView && visibilityOf(actor, file) !== "full") {
    return refuse("status", "You can see only the status of this file at the moment.");
  }
  return rule.check?.(actor, file) ?? YES;
}
