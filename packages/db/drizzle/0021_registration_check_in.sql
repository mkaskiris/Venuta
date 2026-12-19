ALTER TABLE "registration" ADD COLUMN "checked_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "check_in_token" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_check_in_token_unique" UNIQUE("check_in_token");--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_checked_in_at" CHECK ("registration"."checked_in_at" is null or "registration"."status" = 'active');