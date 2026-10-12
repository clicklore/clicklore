-- Theme rows from before this migration keyed the range with a fingerprint appended; they are
-- only a cache.
DELETE FROM "input_themes";--> statement-breakpoint
ALTER TABLE "element_insights" ADD COLUMN IF NOT EXISTS "described" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "input_themes" ADD COLUMN IF NOT EXISTS "fingerprint" text DEFAULT '' NOT NULL;