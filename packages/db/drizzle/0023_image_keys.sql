ALTER TABLE "event" ADD COLUMN "cover_key" text;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "avatar_url";--> statement-breakpoint
UPDATE "organization" SET "logo" = NULL;
