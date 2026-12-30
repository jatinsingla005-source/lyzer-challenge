CREATE SCHEMA "policy_system";
--> statement-breakpoint
CREATE TABLE "access_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" text NOT NULL,
	"authority_limit" bigint,
	"reason" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"requested_by" uuid NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "access_changes_role" CHECK ("access_changes"."role" in ('assistant', 'underwriter', 'senior_underwriter', 'compliance_lead', 'operations_head', 'chief_underwriting_officer')),
	CONSTRAINT "access_changes_not_own_request" CHECK ("access_changes"."resolved_by" is null or "access_changes"."resolved_by" <> "access_changes"."requested_by"),
	CONSTRAINT "access_changes_need_a_person" CHECK ("access_changes"."status" = 'waiting' or "access_changes"."resolved_by" is not null)
);
--> statement-breakpoint
CREATE TABLE "acknowledgements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"recommendation_id" uuid NOT NULL,
	"concern_id" text NOT NULL,
	"acknowledged_by" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acknowledgements_once" UNIQUE("recommendation_id","concern_id","acknowledged_by")
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"preparation" integer NOT NULL,
	"agent" text NOT NULL,
	"model" text NOT NULL,
	"effort" text NOT NULL,
	"prompt_version" text NOT NULL,
	"status" text NOT NULL,
	"problem" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micros" bigint DEFAULT 0 NOT NULL,
	"started_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone,
	CONSTRAINT "agent_runs_workspace_id" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "agent_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"tool" text,
	"gate" text,
	"details" jsonb,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_steps_position" UNIQUE("run_id","position")
);
--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"action" text NOT NULL,
	"email_id" uuid,
	"status" text DEFAULT 'waiting' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approvals_need_a_person" CHECK ("approvals"."status" = 'waiting' or "approvals"."resolved_by" is not null)
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"actor_name" text NOT NULL,
	"event" text NOT NULL,
	"submission_id" uuid,
	"details" jsonb NOT NULL,
	"request_id" uuid,
	"previous_hash" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "audit_events_position" UNIQUE("workspace_id","position"),
	CONSTRAINT "audit_events_request" UNIQUE("workspace_id","request_id"),
	CONSTRAINT "audit_events_person_is_named" CHECK (("audit_events"."actor_kind" = 'person') = ("audit_events"."actor_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "brokers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"firm" text NOT NULL,
	"authorised" boolean NOT NULL,
	"contact" text NOT NULL,
	"email" text NOT NULL,
	CONSTRAINT "brokers_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "brokers_firm" UNIQUE("workspace_id","firm")
);
--> statement-breakpoint
CREATE TABLE "decision_timings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"preparation" integer NOT NULL,
	"active_ms" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp (3) with time zone NOT NULL,
	"last_seen_at" timestamp (3) with time zone NOT NULL,
	"decision_id" uuid
);
--> statement-breakpoint
CREATE TABLE "decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"conditions" text,
	"decided_by" uuid NOT NULL,
	"decided_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"differs_from_agent" boolean,
	"replaced_at" timestamp (3) with time zone,
	CONSTRAINT "decisions_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "decisions_version" UNIQUE("submission_id","version"),
	CONSTRAINT "decisions_kind" CHECK ("decisions"."kind" in ('quote', 'decline'))
);
--> statement-breakpoint
CREATE TABLE "document_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line" text NOT NULL,
	"position" integer NOT NULL,
	"page" integer,
	"sheet" text,
	"text" text NOT NULL,
	"box" jsonb,
	CONSTRAINT "document_lines_line" UNIQUE("document_id","line")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid,
	"email_id" uuid,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"replaced_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_workspace_id" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "earlier_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"insured_name" text NOT NULL,
	"addresses" jsonb NOT NULL,
	"broker_firm" text NOT NULL,
	"received_on" date NOT NULL,
	CONSTRAINT "earlier_submissions_reference" UNIQUE("workspace_id","reference")
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"message_id" text NOT NULL,
	"in_reply_to" text,
	"from_name" text NOT NULL,
	"from_email" text NOT NULL,
	"to_email" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"decision_id" uuid,
	"sent_by" uuid,
	"sorted_by" uuid,
	"sorted_at" timestamp (3) with time zone,
	"at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "emails_message_id" UNIQUE("workspace_id","message_id"),
	CONSTRAINT "emails_kind" CHECK ("emails"."kind" in ('submission', 'reply', 'other', 'query', 'reminder', 'complete', 'referred', 'decision')),
	CONSTRAINT "emails_status" CHECK ("emails"."status" in ('received', 'draft', 'sent', 'failed')),
	CONSTRAINT "emails_sent_by_a_person" CHECK ("emails"."status" <> 'sent' or "emails"."sent_by" is not null)
);
--> statement-breakpoint
CREATE TABLE "eval_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"case_id" text NOT NULL,
	"scores" jsonb NOT NULL,
	"output" jsonb NOT NULL,
	CONSTRAINT "eval_results_case" UNIQUE("run_id","case_id")
);
--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"case_set" text NOT NULL,
	"settings" jsonb NOT NULL,
	"summary" jsonb,
	"cost_micros" bigint DEFAULT 0 NOT NULL,
	"started_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone,
	CONSTRAINT "eval_runs_workspace_id" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"preparation" integer NOT NULL,
	"key" text NOT NULL,
	"observed" jsonb NOT NULL,
	"accepted" jsonb,
	"status" text NOT NULL,
	"corrected_by" uuid,
	"reason" text,
	CONSTRAINT "facts_key" UNIQUE("submission_id","preparation","key"),
	CONSTRAINT "facts_status" CHECK ("facts"."status" in ('verified', 'missing', 'corrected')),
	CONSTRAINT "facts_correction_has_reason" CHECK ("facts"."corrected_by" is null or "facts"."reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "file_openings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"opened_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "file_openings_person" UNIQUE("submission_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "guidance_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"drafted_by" uuid,
	"drafted_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp (3) with time zone,
	"published_at" timestamp (3) with time zone,
	"content" text NOT NULL,
	CONSTRAINT "guidance_versions_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "guidance_versions_number" UNIQUE("workspace_id","version"),
	CONSTRAINT "guidance_versions_status" CHECK ("guidance_versions"."status" in ('draft', 'approved', 'published', 'retired', 'rejected')),
	CONSTRAINT "guidance_versions_not_own_change" CHECK ("guidance_versions"."approved_by" is null or "guidance_versions"."approved_by" <> "guidance_versions"."drafted_by"),
	CONSTRAINT "guidance_versions_needs_approval" CHECK ("guidance_versions"."status" in ('draft', 'rejected') or "guidance_versions"."approved_by" is not null or ("guidance_versions"."drafted_by" is null and "guidance_versions"."version" = 1)),
	CONSTRAINT "guidance_versions_has_author" CHECK ("guidance_versions"."drafted_by" is not null or "guidance_versions"."version" = 1),
	CONSTRAINT "guidance_versions_length" CHECK (char_length("guidance_versions"."content") <= 1500)
);
--> statement-breakpoint
CREATE TABLE "guide_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"drafted_by" uuid,
	"drafted_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp (3) with time zone,
	"published_at" timestamp (3) with time zone,
	"content" jsonb NOT NULL,
	CONSTRAINT "guide_versions_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "guide_versions_number" UNIQUE("workspace_id","version"),
	CONSTRAINT "guide_versions_status" CHECK ("guide_versions"."status" in ('draft', 'approved', 'published', 'retired', 'rejected')),
	CONSTRAINT "guide_versions_not_own_change" CHECK ("guide_versions"."approved_by" is null or "guide_versions"."approved_by" <> "guide_versions"."drafted_by"),
	CONSTRAINT "guide_versions_needs_approval" CHECK ("guide_versions"."status" in ('draft', 'rejected') or "guide_versions"."approved_by" is not null or ("guide_versions"."drafted_by" is null and "guide_versions"."version" = 1)),
	CONSTRAINT "guide_versions_has_author" CHECK ("guide_versions"."drafted_by" is not null or "guide_versions"."version" = 1)
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"written_by" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "past_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"decision_id" uuid,
	"label" text NOT NULL,
	"insured_name" text NOT NULL,
	"operations" text NOT NULL,
	"states" jsonb NOT NULL,
	"total_value" bigint,
	"oldest_building" integer,
	"claims_count" integer,
	"claims_total" bigint,
	"issue" text NOT NULL,
	"decision" text NOT NULL,
	"conditions" text,
	"reason" text NOT NULL,
	"decided_by" text NOT NULL,
	"decided_on" date NOT NULL,
	"what_happened_next" text,
	"withdrawn_at" timestamp (3) with time zone,
	CONSTRAINT "past_cases_label" UNIQUE("workspace_id","label")
);
--> statement-breakpoint
CREATE TABLE "recommendations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"preparation" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"finding" text NOT NULL,
	"recommendation" text NOT NULL,
	"reasons" jsonb NOT NULL,
	"concerns" jsonb NOT NULL,
	"checker" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendations_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "recommendations_revision" UNIQUE("submission_id","preparation","revision")
);
--> statement-breakpoint
CREATE TABLE "resolutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"fact_key" text NOT NULL,
	"value" jsonb NOT NULL,
	"source" text NOT NULL,
	"settled_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rule_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"preparation" integer NOT NULL,
	"guide_version_id" uuid NOT NULL,
	"rule_id" text NOT NULL,
	"outcome" text NOT NULL,
	"settled" boolean NOT NULL,
	"facts_used" jsonb NOT NULL,
	"problems" jsonb NOT NULL,
	CONSTRAINT "rule_results_rule" UNIQUE("submission_id","preparation","rule_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"status_since" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"insured_name" text NOT NULL,
	"broker_firm" text NOT NULL,
	"broker_contact" text NOT NULL,
	"broker_email" text NOT NULL,
	"received_at" timestamp (3) with time zone NOT NULL,
	"answer_by" date,
	"deadline" date NOT NULL,
	"cover_start" date,
	"total_value" bigint,
	"result_group" text,
	"failed_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preparation" integer DEFAULT 0 NOT NULL,
	"prepared_at" timestamp (3) with time zone,
	"by_hand" boolean DEFAULT false NOT NULL,
	"guide_version_id" uuid,
	"guidance_version_id" uuid,
	"assistant_id" uuid,
	"underwriter_id" uuid,
	"senior_id" uuid,
	"sent_at" timestamp (3) with time zone,
	"referred_by" uuid,
	"cleared_matches" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_reason" text,
	"policy_state" text DEFAULT 'none' NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "submissions_reference" UNIQUE("workspace_id","reference"),
	CONSTRAINT "submissions_status" CHECK ("submissions"."status" in ('received', 'preparing', 'needs_information', 'waiting_for_broker', 'ready_to_send', 'with_underwriter', 'with_senior', 'compliance_hold', 'failed', 'decided', 'closed')),
	CONSTRAINT "submissions_policy_state" CHECK ("submissions"."policy_state" in ('none', 'pending', 'recorded', 'on_hold'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"role" text NOT NULL,
	"authority_limit" bigint,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_workspace_id" UNIQUE("workspace_id","id"),
	CONSTRAINT "users_role" CHECK ("users"."role" in ('assistant', 'underwriter', 'senior_underwriter', 'compliance_lead', 'operations_head', 'chief_underwriting_officer')),
	CONSTRAINT "users_underwriter_has_limit" CHECK ("users"."role" <> 'underwriter' or "users"."authority_limit" is not null)
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"kind" text DEFAULT 'demo' NOT NULL,
	"time_zone" text NOT NULL,
	"next_reference" integer DEFAULT 1042 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "policy_system"."policy_entries" (
	"decision_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"insured_name" text NOT NULL,
	"conditions" text,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "access_changes" ADD CONSTRAINT "access_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_changes" ADD CONSTRAINT "access_changes_person" FOREIGN KEY ("workspace_id","person_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_changes" ADD CONSTRAINT "access_changes_requested_by" FOREIGN KEY ("workspace_id","requested_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_changes" ADD CONSTRAINT "access_changes_resolved_by" FOREIGN KEY ("workspace_id","resolved_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgements" ADD CONSTRAINT "acknowledgements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgements" ADD CONSTRAINT "acknowledgements_recommendation" FOREIGN KEY ("workspace_id","recommendation_id") REFERENCES "public"."recommendations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgements" ADD CONSTRAINT "acknowledgements_person" FOREIGN KEY ("workspace_id","acknowledged_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_steps" ADD CONSTRAINT "agent_steps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_steps" ADD CONSTRAINT "agent_steps_run" FOREIGN KEY ("workspace_id","run_id") REFERENCES "public"."agent_runs"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_email" FOREIGN KEY ("workspace_id","email_id") REFERENCES "public"."emails"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_resolved_by" FOREIGN KEY ("workspace_id","resolved_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor" FOREIGN KEY ("workspace_id","actor_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brokers" ADD CONSTRAINT "brokers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_timings" ADD CONSTRAINT "decision_timings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_timings" ADD CONSTRAINT "decision_timings_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_timings" ADD CONSTRAINT "decision_timings_person" FOREIGN KEY ("workspace_id","person_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_timings" ADD CONSTRAINT "decision_timings_decision" FOREIGN KEY ("workspace_id","decision_id") REFERENCES "public"."decisions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_decided_by" FOREIGN KEY ("workspace_id","decided_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_email" FOREIGN KEY ("workspace_id","email_id") REFERENCES "public"."emails"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_replaced_by" FOREIGN KEY ("workspace_id","replaced_by") REFERENCES "public"."documents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earlier_submissions" ADD CONSTRAINT "earlier_submissions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_decision" FOREIGN KEY ("workspace_id","decision_id") REFERENCES "public"."decisions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_sent_by" FOREIGN KEY ("workspace_id","sent_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_sorted_by" FOREIGN KEY ("workspace_id","sorted_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_run" FOREIGN KEY ("workspace_id","run_id") REFERENCES "public"."eval_runs"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_corrected_by" FOREIGN KEY ("workspace_id","corrected_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_openings" ADD CONSTRAINT "file_openings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_openings" ADD CONSTRAINT "file_openings_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_openings" ADD CONSTRAINT "file_openings_opened_by" FOREIGN KEY ("workspace_id","person_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guidance_versions" ADD CONSTRAINT "guidance_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guidance_versions" ADD CONSTRAINT "guidance_versions_drafted_by" FOREIGN KEY ("workspace_id","drafted_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guidance_versions" ADD CONSTRAINT "guidance_versions_approved_by" FOREIGN KEY ("workspace_id","approved_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_versions" ADD CONSTRAINT "guide_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_versions" ADD CONSTRAINT "guide_versions_drafted_by" FOREIGN KEY ("workspace_id","drafted_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_versions" ADD CONSTRAINT "guide_versions_approved_by" FOREIGN KEY ("workspace_id","approved_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_written_by" FOREIGN KEY ("workspace_id","written_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_cases" ADD CONSTRAINT "past_cases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_cases" ADD CONSTRAINT "past_cases_decision" FOREIGN KEY ("workspace_id","decision_id") REFERENCES "public"."decisions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_settled_by" FOREIGN KEY ("workspace_id","settled_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_results" ADD CONSTRAINT "rule_results_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_results" ADD CONSTRAINT "rule_results_submission" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submissions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_results" ADD CONSTRAINT "rule_results_guide_version" FOREIGN KEY ("workspace_id","guide_version_id") REFERENCES "public"."guide_versions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_guide_version" FOREIGN KEY ("workspace_id","guide_version_id") REFERENCES "public"."guide_versions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_guidance_version" FOREIGN KEY ("workspace_id","guidance_version_id") REFERENCES "public"."guidance_versions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assistant" FOREIGN KEY ("workspace_id","assistant_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_underwriter" FOREIGN KEY ("workspace_id","underwriter_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_senior" FOREIGN KEY ("workspace_id","senior_id") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_referred_by" FOREIGN KEY ("workspace_id","referred_by") REFERENCES "public"."users"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_by_submission" ON "agent_runs" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "approvals_by_submission" ON "approvals" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "audit_events_by_submission" ON "audit_events" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "decision_timings_open" ON "decision_timings" USING btree ("submission_id","person_id") WHERE "decision_timings"."decision_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_one_current" ON "decisions" USING btree ("submission_id") WHERE "decisions"."replaced_at" is null;--> statement-breakpoint
CREATE INDEX "documents_by_submission" ON "documents" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "emails_by_submission" ON "emails" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "guidance_versions_one_published" ON "guidance_versions" USING btree ("workspace_id") WHERE "guidance_versions"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "guide_versions_one_published" ON "guide_versions" USING btree ("workspace_id") WHERE "guide_versions"."status" = 'published';--> statement-breakpoint
CREATE INDEX "notes_by_submission" ON "notes" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "resolutions_by_submission" ON "resolutions" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "sessions_by_user" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "submissions_by_status" ON "submissions" USING btree ("workspace_id","status");