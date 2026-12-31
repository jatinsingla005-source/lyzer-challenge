ALTER TABLE "recommendations" ADD COLUMN "condition" jsonb;--> statement-breakpoint
ALTER TABLE "recommendations" ADD COLUMN "strengths" jsonb;--> statement-breakpoint
ALTER TABLE "recommendations" ADD COLUMN "claims_pattern" jsonb;--> statement-breakpoint
ALTER TABLE "recommendations" ADD COLUMN "disaster" jsonb;