-- M8: existing insights keep source 'ai' (the column default); every user, existing ones
-- included, starts on rule-based priority. Text + CHECK instead of enums: no enum value is added,
-- so nothing here can hit Postgres 55P04 when Drizzle applies pending migrations in one transaction.
ALTER TABLE "thread_insights" ALTER COLUMN "ai_provider" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "thread_insights" ADD COLUMN "source" text DEFAULT 'ai' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "prioritization" text DEFAULT 'rules' NOT NULL;--> statement-breakpoint
CREATE INDEX "messages_account_from_user_idx" ON "messages" USING btree ("mail_account_id") WHERE "messages"."is_from_user";--> statement-breakpoint
ALTER TABLE "thread_insights" ADD CONSTRAINT "thread_insights_source_check" CHECK ("thread_insights"."source" in ('rules', 'ai'));--> statement-breakpoint
ALTER TABLE "thread_insights" ADD CONSTRAINT "thread_insights_ai_provider_check" CHECK ("thread_insights"."source" = 'rules' or "thread_insights"."ai_provider" is not null);--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_prioritization_check" CHECK ("user_preferences"."prioritization" in ('rules', 'ai'));