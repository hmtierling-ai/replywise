-- M8 Task 13: AI classification is the default again, with Claude Haiku 5.5 as the default
-- classification model, and users can turn classification off ('off').
-- Data: migration 0005 put every user on 'rules' by default; nobody chose it (the Settings choice
-- shipped in the same milestone), so every 'rules' row moves to 'ai'. Chosen classification models
-- are kept: only the column default changes. Text + CHECK, no enum: no Postgres 55P04 risk.
ALTER TABLE "user_preferences" DROP CONSTRAINT "user_preferences_prioritization_check";--> statement-breakpoint
ALTER TABLE "user_preferences" ALTER COLUMN "classification_model" SET DEFAULT 'claude-haiku-5-5';--> statement-breakpoint
ALTER TABLE "user_preferences" ALTER COLUMN "prioritization" SET DEFAULT 'ai';--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_prioritization_check" CHECK ("user_preferences"."prioritization" in ('ai', 'rules', 'off'));--> statement-breakpoint
UPDATE "user_preferences" SET "prioritization" = 'ai' WHERE "prioritization" = 'rules';
