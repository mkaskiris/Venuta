ALTER TABLE "registration" ADD COLUMN "attendee_email_changes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;