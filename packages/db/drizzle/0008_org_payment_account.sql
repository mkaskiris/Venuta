ALTER TABLE "organization" ADD COLUMN "payment_provider" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "payment_account_id" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "payment_connected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_payment_provider" CHECK ("organization"."payment_provider" in ('stripe'));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_payment_account" CHECK (("organization"."payment_provider" is null) = ("organization"."payment_account_id" is null));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_payment_connected" CHECK ("organization"."payment_connected_at" is null or "organization"."payment_account_id" is not null);