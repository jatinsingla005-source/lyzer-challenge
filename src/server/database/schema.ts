import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Findings } from "@/agents/reader";
import type { ObservedValue } from "@/domain/facts";
import { CHANGE_STATUSES, type ChangeAnswer, type ReportChange } from "@/domain/feedback";
import { type AskedQuestion, QUESTION_STATUSES, type QuestionAnswer } from "@/domain/questions";
import type { Group } from "@/domain/grouping";
import type { Guide, RuleId } from "@/domain/guide";
import { type AgentName, type Role, ROLES } from "@/domain/people";
import type { Outcome } from "@/domain/rules";
import { type Status, STATUSES } from "@/domain/statuses";
import type { Recommendation } from "@/domain/views";
import type { FileProblem, ParsedLine } from "@/parser/types";

/*
 * Every table has a workspace. Links between tables carry the workspace too, so the
 * database itself refuses to join a row in one workspace to a row in another.
 */

const id = () => uuid("id").primaryKey().defaultRandom();
const moment = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const createdAt = () => moment("created_at").notNull().defaultNow();
const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id);
const bytes = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(", "))})`;

interface Linked {
  workspaceId: AnyPgColumn;
  id: AnyPgColumn;
}
/** A link that can only point to a row in the same workspace. */
const linked = (name: string, workspace: AnyPgColumn, column: AnyPgColumn, target: () => Linked) =>
  foreignKey({
    name,
    columns: [workspace, column],
    get foreignColumns(): [AnyPgColumn, AnyPgColumn] {
      return [target().workspaceId, target().id];
    },
  } as Parameters<typeof foreignKey>[0]);

/** Infrastructure, not business data, so it has no workspace. */
export const serviceHeartbeats = pgTable("service_heartbeats", {
  service: text("service").primaryKey(),
  beatAt: timestamp("beat_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaces = pgTable("workspaces", {
  id: id(),
  code: text("code").notNull().unique(),
  kind: text("kind").$type<"demo" | "evaluation">().notNull().default("demo"),
  timeZone: text("time_zone").notNull(),
  nextReference: integer("next_reference").notNull().default(1042),
  createdAt: createdAt(),
  lastUsedAt: moment("last_used_at").notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: text("role").$type<Role>().notNull(),
    authorityLimit: bigint("authority_limit", { mode: "number" }),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("users_workspace_id").on(table.workspaceId, table.id),
    check("users_role", oneOf(table.role, ROLES)),
    check("users_underwriter_has_limit", sql`${table.role} <> 'underwriter' or ${table.authorityLimit} is not null`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid("user_id").notNull(),
    token: text("token").notNull().unique(),
    expiresAt: moment("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [linked("sessions_user", table.workspaceId, table.userId, () => users), index("sessions_by_user").on(table.userId)],
);

export const brokers = pgTable(
  "brokers",
  {
    id: id(),
    workspaceId: workspaceId(),
    firm: text("firm").notNull(),
    authorised: boolean("authorised").notNull(),
    contact: text("contact").notNull(),
    email: text("email").notNull(),
  },
  (table) => [
    unique("brokers_workspace_id").on(table.workspaceId, table.id),
    unique("brokers_firm").on(table.workspaceId, table.firm),
  ],
);

/** Business received before this product, so the same business from another broker is noticed. */
export const earlierSubmissions = pgTable(
  "earlier_submissions",
  {
    id: id(),
    workspaceId: workspaceId(),
    reference: text("reference").notNull(),
    insuredName: text("insured_name").notNull(),
    addresses: jsonb("addresses").$type<string[]>().notNull(),
    brokerFirm: text("broker_firm").notNull(),
    receivedOn: date("received_on").notNull(),
  },
  (table) => [unique("earlier_submissions_reference").on(table.workspaceId, table.reference)],
);

export const VERSION_STATUSES = ["draft", "approved", "published", "retired", "rejected"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

const versionColumns = () => ({
  id: id(),
  workspaceId: workspaceId(),
  version: integer("version").notNull(),
  status: text("status").$type<VersionStatus>().notNull(),
  reason: text("reason").notNull(),
  /** Null only for the first version, which came with the product. */
  draftedBy: uuid("drafted_by"),
  draftedAt: moment("drafted_at").notNull().defaultNow(),
  approvedBy: uuid("approved_by"),
  approvedAt: moment("approved_at"),
  publishedAt: moment("published_at"),
});

type VersionTable = Record<"workspaceId" | "id" | "version" | "status" | "draftedBy" | "approvedBy", AnyPgColumn>;
const versionRules = (name: string, table: VersionTable) => [
  unique(`${name}_workspace_id`).on(table.workspaceId as never, table.id as never),
  unique(`${name}_number`).on(table.workspaceId as never, table.version as never),
  uniqueIndex(`${name}_one_published`)
    .on(table.workspaceId as never)
    .where(sql`${table.status} = 'published'`),
  check(`${name}_status`, oneOf(table.status, VERSION_STATUSES)),
  check(`${name}_not_own_change`, sql`${table.approvedBy} is null or ${table.approvedBy} <> ${table.draftedBy}`),
  check(
    `${name}_needs_approval`,
    sql`${table.status} in ('draft', 'rejected') or ${table.approvedBy} is not null or (${table.draftedBy} is null and ${table.version} = 1)`,
  ),
  check(`${name}_has_author`, sql`${table.draftedBy} is not null or ${table.version} = 1`),
  linked(`${name}_drafted_by`, table.workspaceId, table.draftedBy, () => users),
  linked(`${name}_approved_by`, table.workspaceId, table.approvedBy, () => users),
];

export const guideVersions = pgTable(
  "guide_versions",
  { ...versionColumns(), content: jsonb("content").$type<Guide>().notNull() },
  (table) => versionRules("guide_versions", table),
);

export const guidanceVersions = pgTable(
  "guidance_versions",
  { ...versionColumns(), content: text("content").notNull() },
  (table) => [
    ...versionRules("guidance_versions", table),
    check("guidance_versions_length", sql`char_length(${table.content}) <= 1500`),
  ],
);

export const POLICY_STATES = ["none", "pending", "recorded", "on_hold"] as const;

export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    workspaceId: workspaceId(),
    reference: text("reference").notNull(),
    /** Goes up with every change, so two people can't overwrite each other. */
    version: integer("version").notNull().default(1),
    status: text("status").$type<Status>().notNull().default("received"),
    statusSince: moment("status_since").notNull().defaultNow(),
    insuredName: text("insured_name").notNull(),
    brokerFirm: text("broker_firm").notNull(),
    brokerContact: text("broker_contact").notNull(),
    brokerEmail: text("broker_email").notNull(),
    receivedAt: moment("received_at").notNull(),
    answerBy: date("answer_by"),
    deadline: date("deadline").notNull(),
    coverStart: date("cover_start"),
    totalValue: bigint("total_value", { mode: "number" }),
    group: text("result_group").$type<Group>(),
    failedRules: jsonb("failed_rules").$type<RuleId[]>().notNull().default([]),
    /** Which round of preparation the current facts and results belong to. */
    preparation: integer("preparation").notNull().default(0),
    preparedAt: moment("prepared_at"),
    /** The agents are skipped, because a person is entering the facts. */
    byHand: boolean("by_hand").notNull().default(false),
    guideVersionId: uuid("guide_version_id"),
    guidanceVersionId: uuid("guidance_version_id"),
    assistantId: uuid("assistant_id"),
    underwriterId: uuid("underwriter_id"),
    seniorId: uuid("senior_id"),
    sentAt: moment("sent_at"),
    referredBy: uuid("referred_by"),
    /** Names on the sanctions list that the compliance lead decided are someone else. */
    clearedMatches: jsonb("cleared_matches").$type<string[]>().notNull().default([]),
    closedReason: text("closed_reason"),
    /** Set while the agents work on a change the assistant asked for. */
    updatingSince: moment("updating_since"),
    /** "pending" until the policy system confirms what it was told. */
    policyState: text("policy_state").$type<(typeof POLICY_STATES)[number]>().notNull().default("none"),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("submissions_workspace_id").on(table.workspaceId, table.id),
    unique("submissions_reference").on(table.workspaceId, table.reference),
    index("submissions_by_status").on(table.workspaceId, table.status),
    check("submissions_status", oneOf(table.status, STATUSES)),
    check("submissions_policy_state", oneOf(table.policyState, POLICY_STATES)),
    linked("submissions_guide_version", table.workspaceId, table.guideVersionId, () => guideVersions),
    linked("submissions_guidance_version", table.workspaceId, table.guidanceVersionId, () => guidanceVersions),
    linked("submissions_assistant", table.workspaceId, table.assistantId, () => users),
    linked("submissions_underwriter", table.workspaceId, table.underwriterId, () => users),
    linked("submissions_senior", table.workspaceId, table.seniorId, () => users),
    linked("submissions_referred_by", table.workspaceId, table.referredBy, () => users),
  ],
);

const submissionId = () => uuid("submission_id").notNull();

export const EMAIL_KINDS = [
  "submission",
  "reply",
  "other",
  "query",
  "reminder",
  "complete",
  "referred",
  "decision",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];
const EMAIL_STATUSES = ["received", "draft", "sent", "failed"] as const;

export const decisions = pgTable(
  "decisions",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    version: integer("version").notNull(),
    kind: text("kind").$type<"quote" | "decline">().notNull(),
    reason: text("reason").notNull(),
    conditions: text("conditions"),
    /** Always a person. Agents aren't in `users`, so the database can't store a decision by one. */
    decidedBy: uuid("decided_by").notNull(),
    decidedAt: moment("decided_at").notNull().defaultNow(),
    differsFromAgent: boolean("differs_from_agent"),
    /** Set when the file is reopened. The decision stays in the record. */
    replacedAt: moment("replaced_at"),
  },
  (table) => [
    unique("decisions_workspace_id").on(table.workspaceId, table.id),
    unique("decisions_version").on(table.submissionId, table.version),
    uniqueIndex("decisions_one_current").on(table.submissionId).where(sql`${table.replacedAt} is null`),
    check("decisions_kind", oneOf(table.kind, ["quote", "decline"])),
    linked("decisions_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("decisions_decided_by", table.workspaceId, table.decidedBy, () => users),
  ],
);

export const emails = pgTable(
  "emails",
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Null while an email is waiting in "Other emails". */
    submissionId: uuid("submission_id"),
    kind: text("kind").$type<EmailKind>().notNull(),
    status: text("status").$type<(typeof EMAIL_STATUSES)[number]>().notNull(),
    messageId: text("message_id").notNull(),
    inReplyTo: text("in_reply_to"),
    fromName: text("from_name").notNull(),
    fromEmail: text("from_email").notNull(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    /** Set on a decision email, so a reopened file needs a new reply. */
    decisionId: uuid("decision_id"),
    sentBy: uuid("sent_by"),
    /** When an email in "Other emails" was dealt with, and by whom. */
    sortedBy: uuid("sorted_by"),
    sortedAt: moment("sorted_at"),
    /** When it was sent, according to the email itself. */
    at: moment("at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("emails_workspace_id").on(table.workspaceId, table.id),
    unique("emails_message_id").on(table.workspaceId, table.messageId),
    index("emails_by_submission").on(table.submissionId),
    check("emails_kind", oneOf(table.kind, EMAIL_KINDS)),
    check("emails_status", oneOf(table.status, EMAIL_STATUSES)),
    check("emails_sent_by_a_person", sql`${table.status} <> 'sent' or ${table.sentBy} is not null`),
    linked("emails_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("emails_decision", table.workspaceId, table.decisionId, () => decisions),
    linked("emails_sent_by", table.workspaceId, table.sentBy, () => users),
    linked("emails_sorted_by", table.workspaceId, table.sortedBy, () => users),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Null while its email is waiting in "Other emails". */
    submissionId: uuid("submission_id"),
    emailId: uuid("email_id"),
    name: text("name").notNull(),
    type: text("type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    content: bytes("content").notNull(),
    /** Set when a corrected copy arrives. The old one stays. */
    replacedBy: uuid("replaced_by"),
    /** When its text was read into lines. Each document is read once. */
    readAt: moment("read_at"),
    /** Why it couldn't be read, in words for the assistant. */
    problem: jsonb("problem").$type<{ kind: FileProblem; text: string }>(),
    /** What a reader of the lines should know, such as a hidden row that was left out. */
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (table) => [
    unique("documents_workspace_id").on(table.workspaceId, table.id),
    index("documents_by_submission").on(table.submissionId),
    linked("documents_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("documents_email", table.workspaceId, table.emailId, () => emails),
    foreignKey({
      name: "documents_replaced_by",
      columns: [table.workspaceId, table.replacedBy],
      foreignColumns: [table.workspaceId, table.id],
    }),
  ],
);

export const documentLines = pgTable(
  "document_lines",
  {
    id: id(),
    workspaceId: workspaceId(),
    documentId: uuid("document_id").notNull(),
    /** Such as "P1-L4", or "S1-C5" for a spreadsheet cell. Unique within the document. */
    line: text("line").notNull(),
    position: integer("position").notNull(),
    page: integer("page"),
    sheet: text("sheet"),
    text: text("text").notNull(),
    /** Where the line sits on the page, so it can be highlighted. */
    box: jsonb("box").$type<ParsedLine["box"]>(),
    /** The pieces of a line that stand apart on the page, such as the columns of a table. */
    parts: jsonb("parts").$type<ParsedLine["parts"]>(),
  },
  (table) => [
    unique("document_lines_line").on(table.documentId, table.line),
    linked("document_lines_document", table.workspaceId, table.documentId, () => documents),
  ],
);

export const facts = pgTable(
  "facts",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    key: text("key").notNull(),
    values: jsonb("observed").$type<ObservedValue[]>().notNull(),
    accepted: jsonb("accepted").$type<ObservedValue>(),
    status: text("status").$type<"verified" | "missing" | "corrected">().notNull(),
    correctedBy: uuid("corrected_by"),
    reason: text("reason"),
  },
  (table) => [
    unique("facts_key").on(table.submissionId, table.preparation, table.key),
    check("facts_status", oneOf(table.status, ["verified", "missing", "corrected"])),
    check("facts_correction_has_reason", sql`${table.correctedBy} is null or ${table.reason} is not null`),
    linked("facts_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("facts_corrected_by", table.workspaceId, table.correctedBy, () => users),
  ],
);

export const resolutions = pgTable(
  "resolutions",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    factKey: text("fact_key").notNull(),
    value: jsonb("value").$type<string | number>().notNull(),
    source: text("source").notNull(),
    /** Null when the broker's own answer settled it. */
    settledBy: uuid("settled_by"),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("resolutions_by_submission").on(table.submissionId),
    linked("resolutions_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("resolutions_settled_by", table.workspaceId, table.settledBy, () => users),
  ],
);

export const notes = pgTable(
  "notes",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    kind: text("kind").$type<"phone" | "message">().notNull(),
    text: text("text").notNull(),
    writtenBy: uuid("written_by").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("notes_by_submission").on(table.submissionId),
    linked("notes_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("notes_written_by", table.workspaceId, table.writtenBy, () => users),
  ],
);

export const ruleResults = pgTable(
  "rule_results",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    guideVersionId: uuid("guide_version_id").notNull(),
    ruleId: text("rule_id").$type<RuleId>().notNull(),
    outcome: text("outcome").$type<Outcome>().notNull(),
    settled: boolean("settled").notNull(),
    factsUsed: jsonb("facts_used").$type<string[]>().notNull(),
    problems: jsonb("problems").$type<string[]>().notNull(),
  },
  (table) => [
    unique("rule_results_rule").on(table.submissionId, table.preparation, table.ruleId),
    linked("rule_results_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("rule_results_guide_version", table.workspaceId, table.guideVersionId, () => guideVersions),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    agent: text("agent").$type<AgentName>().notNull(),
    model: text("model").notNull(),
    effort: text("effort").notNull(),
    promptVersion: text("prompt_version").notNull(),
    status: text("status").$type<"running" | "finished" | "failed" | "stopped">().notNull(),
    problem: text("problem"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** Millionths of a dollar, so small amounts add up exactly. */
    costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
    /** What went in. The same input isn't read twice. */
    inputHash: text("input_hash"),
    /** Set when the model's reply was recorded earlier, so nothing was spent this time. */
    recordedAt: moment("recorded_at"),
    /** What the agent noticed besides the facts. */
    result: jsonb("result").$type<Findings>(),
    startedAt: moment("started_at").notNull().defaultNow(),
    finishedAt: moment("finished_at"),
  },
  (table) => [
    unique("agent_runs_workspace_id").on(table.workspaceId, table.id),
    index("agent_runs_by_submission").on(table.submissionId),
    linked("agent_runs_submission", table.workspaceId, table.submissionId, () => submissions),
  ],
);

export const agentSteps = pgTable(
  "agent_steps",
  {
    id: id(),
    workspaceId: workspaceId(),
    runId: uuid("run_id").notNull(),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    tool: text("tool"),
    gate: text("gate").$type<"allow" | "hold" | "refuse">(),
    details: jsonb("details").$type<unknown>(),
    durationMs: integer("duration_ms").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    unique("agent_steps_position").on(table.runId, table.position),
    linked("agent_steps_run", table.workspaceId, table.runId, () => agentRuns),
  ],
);

export const recommendations = pgTable(
  "recommendations",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    revision: integer("revision").notNull().default(1),
    finding: text("finding").notNull(),
    recommendation: text("recommendation").$type<Recommendation["recommendation"]>().notNull(),
    reasons: jsonb("reasons").$type<Recommendation["reasons"]>().notNull(),
    concerns: jsonb("concerns").$type<Recommendation["concerns"]>().notNull(),
    checker: jsonb("checker").$type<Recommendation["checker"]>().notNull(),
    // Reports made before these were added leave them empty.
    condition: jsonb("condition").$type<Recommendation["condition"]>(),
    strengths: jsonb("strengths").$type<Recommendation["strengths"]>(),
    claimsPattern: jsonb("claims_pattern").$type<Recommendation["claimsPattern"]>(),
    disaster: jsonb("disaster").$type<Recommendation["disaster"]>(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("recommendations_workspace_id").on(table.workspaceId, table.id),
    unique("recommendations_revision").on(table.submissionId, table.preparation, table.revision),
    linked("recommendations_submission", table.workspaceId, table.submissionId, () => submissions),
  ],
);

/** What the assistant asked the agents to change in a report, and what they did about it. */
export const changeRequests = pgTable(
  "change_requests",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    requestedBy: uuid("requested_by").notNull(),
    text: text("text").notNull(),
    status: text("status").$type<ReportChange["status"]>().notNull(),
    problem: text("problem"),
    answers: jsonb("answers").$type<ChangeAnswer[]>(),
    /** The version it led to. */
    recommendationId: uuid("recommendation_id"),
    createdAt: createdAt(),
    finishedAt: moment("finished_at"),
  },
  (table) => [
    index("change_requests_by_submission").on(table.submissionId),
    check("change_requests_status", oneOf(table.status, CHANGE_STATUSES)),
    linked("change_requests_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("change_requests_requested_by", table.workspaceId, table.requestedBy, () => users),
    linked("change_requests_recommendation", table.workspaceId, table.recommendationId, () => recommendations),
  ],
);

/** What someone asked about a report, and the answer. */
export const questions = pgTable(
  "questions",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    preparation: integer("preparation").notNull(),
    askedBy: uuid("asked_by").notNull(),
    text: text("text").notNull(),
    status: text("status").$type<AskedQuestion["status"]>().notNull(),
    problem: text("problem"),
    answer: jsonb("answer").$type<QuestionAnswer>(),
    createdAt: createdAt(),
    finishedAt: moment("finished_at"),
  },
  (table) => [
    index("questions_by_submission").on(table.submissionId),
    index("questions_by_day").on(table.workspaceId, table.createdAt),
    check("questions_status", oneOf(table.status, QUESTION_STATUSES)),
    linked("questions_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("questions_asked_by", table.workspaceId, table.askedBy, () => users),
  ],
);

export const acknowledgements = pgTable(
  "acknowledgements",
  {
    id: id(),
    workspaceId: workspaceId(),
    recommendationId: uuid("recommendation_id").notNull(),
    concernId: text("concern_id").notNull(),
    acknowledgedBy: uuid("acknowledged_by").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("acknowledgements_once").on(table.recommendationId, table.concernId, table.acknowledgedBy),
    linked("acknowledgements_recommendation", table.workspaceId, table.recommendationId, () => recommendations),
    linked("acknowledgements_person", table.workspaceId, table.acknowledgedBy, () => users),
  ],
);

/** Something an agent asked for that waits for a person. */
export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    requestedBy: text("requested_by").$type<AgentName>().notNull(),
    action: text("action").notNull(),
    emailId: uuid("email_id"),
    status: text("status").$type<"waiting" | "approved" | "rejected">().notNull().default("waiting"),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: moment("resolved_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("approvals_by_submission").on(table.submissionId),
    check("approvals_need_a_person", sql`${table.status} = 'waiting' or ${table.resolvedBy} is not null`),
    linked("approvals_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("approvals_email", table.workspaceId, table.emailId, () => emails),
    linked("approvals_resolved_by", table.workspaceId, table.resolvedBy, () => users),
  ],
);

export const pastCases = pgTable(
  "past_cases",
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Null for the 40 invented earlier decisions. */
    decisionId: uuid("decision_id"),
    label: text("label").notNull(),
    insuredName: text("insured_name").notNull(),
    operations: text("operations").notNull(),
    states: jsonb("states").$type<string[]>().notNull(),
    /** Null when a file was declined before its total was known. */
    totalValue: bigint("total_value", { mode: "number" }),
    oldestBuilding: integer("oldest_building"),
    claimsCount: integer("claims_count"),
    claimsTotal: bigint("claims_total", { mode: "number" }),
    issue: text("issue").notNull(),
    decision: text("decision").$type<"quote" | "decline" | "refer">().notNull(),
    conditions: text("conditions"),
    reason: text("reason").notNull(),
    decidedBy: text("decided_by").notNull(),
    decidedOn: date("decided_on").notNull(),
    whatHappenedNext: text("what_happened_next"),
    /** Set when the decision behind it is reopened, so it's no longer used as an example. */
    withdrawnAt: moment("withdrawn_at"),
  },
  (table) => [
    unique("past_cases_label").on(table.workspaceId, table.label),
    linked("past_cases_decision", table.workspaceId, table.decisionId, () => decisions),
  ],
);

export const decisionTimings = pgTable(
  "decision_timings",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    personId: uuid("person_id").notNull(),
    preparation: integer("preparation").notNull(),
    activeMs: integer("active_ms").notNull().default(0),
    startedAt: moment("started_at").notNull(),
    lastSeenAt: moment("last_seen_at").notNull(),
    decisionId: uuid("decision_id"),
  },
  (table) => [
    uniqueIndex("decision_timings_open").on(table.submissionId, table.personId).where(sql`${table.decisionId} is null`),
    linked("decision_timings_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("decision_timings_person", table.workspaceId, table.personId, () => users),
    linked("decision_timings_decision", table.workspaceId, table.decisionId, () => decisions),
  ],
);

/** When each person last had a file open, so new work can be marked until it's opened. */
export const fileOpenings = pgTable(
  "file_openings",
  {
    id: id(),
    workspaceId: workspaceId(),
    submissionId: submissionId(),
    personId: uuid("person_id").notNull(),
    openedAt: moment("opened_at").notNull(),
  },
  (table) => [
    unique("file_openings_person").on(table.submissionId, table.personId),
    linked("file_openings_submission", table.workspaceId, table.submissionId, () => submissions),
    linked("file_openings_opened_by", table.workspaceId, table.personId, () => users),
  ],
);

/** A change to someone's role or authority limit. It needs a second person. */
export const accessChanges = pgTable(
  "access_changes",
  {
    id: id(),
    workspaceId: workspaceId(),
    personId: uuid("person_id").notNull(),
    role: text("role").$type<Role>().notNull(),
    authorityLimit: bigint("authority_limit", { mode: "number" }),
    reason: text("reason").notNull(),
    status: text("status").$type<"waiting" | "approved" | "rejected">().notNull().default("waiting"),
    requestedBy: uuid("requested_by").notNull(),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: moment("resolved_at"),
    createdAt: createdAt(),
  },
  (table) => [
    check("access_changes_role", oneOf(table.role, ROLES)),
    check("access_changes_not_own_request", sql`${table.resolvedBy} is null or ${table.resolvedBy} <> ${table.requestedBy}`),
    check("access_changes_need_a_person", sql`${table.status} = 'waiting' or ${table.resolvedBy} is not null`),
    linked("access_changes_person", table.workspaceId, table.personId, () => users),
    linked("access_changes_requested_by", table.workspaceId, table.requestedBy, () => users),
    linked("access_changes_resolved_by", table.workspaceId, table.resolvedBy, () => users),
  ],
);

/**
 * This table and the next aren't used: test results are saved as files in `data/evals`. They stay
 * because dropping them would stop the previous release from being put back.
 */
export const evalRuns = pgTable(
  "eval_runs",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    caseSet: text("case_set").notNull(),
    settings: jsonb("settings").$type<unknown>().notNull(),
    summary: jsonb("summary").$type<unknown>(),
    costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
    startedAt: moment("started_at").notNull().defaultNow(),
    finishedAt: moment("finished_at"),
  },
  (table) => [unique("eval_runs_workspace_id").on(table.workspaceId, table.id)],
);

export const evalResults = pgTable(
  "eval_results",
  {
    id: id(),
    workspaceId: workspaceId(),
    runId: uuid("run_id").notNull(),
    caseId: text("case_id").notNull(),
    scores: jsonb("scores").$type<unknown>().notNull(),
    output: jsonb("output").$type<unknown>().notNull(),
  },
  (table) => [
    unique("eval_results_case").on(table.runId, table.caseId),
    linked("eval_results_run", table.workspaceId, table.runId, () => evalRuns),
  ],
);

/**
 * Everything that happened, in order. A trigger blocks changes and deletions, and each event
 * holds the hash of the one before it, so tampering can be detected.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    workspaceId: workspaceId(),
    position: integer("position").notNull(),
    at: moment("at").notNull(),
    actorKind: text("actor_kind").$type<"person" | "agent" | "system">().notNull(),
    actorId: uuid("actor_id"),
    actorName: text("actor_name").notNull(),
    event: text("event").notNull(),
    submissionId: uuid("submission_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull(),
    /** Set by the browser for each click, so a repeated click is recognised. */
    requestId: uuid("request_id"),
    previousHash: text("previous_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (table) => [
    unique("audit_events_position").on(table.workspaceId, table.position),
    unique("audit_events_request").on(table.workspaceId, table.requestId),
    index("audit_events_by_submission").on(table.submissionId),
    check("audit_events_person_is_named", sql`(${table.actorKind} = 'person') = (${table.actorId} is not null)`),
    linked("audit_events_actor", table.workspaceId, table.actorId, () => users),
    linked("audit_events_submission", table.workspaceId, table.submissionId, () => submissions),
  ],
);
