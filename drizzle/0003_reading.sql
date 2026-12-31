ALTER TABLE "agent_runs" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "recorded_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "result" jsonb;--> statement-breakpoint
ALTER TABLE "document_lines" ADD COLUMN "parts" jsonb;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "read_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "problem" jsonb;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "notes" jsonb DEFAULT '[]'::jsonb NOT NULL;